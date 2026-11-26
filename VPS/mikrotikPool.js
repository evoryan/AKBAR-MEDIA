const crypto = require('crypto');

let DefaultRouterOSClient = null;
function resolveRouterOSClient() {
    if (!DefaultRouterOSClient) {
        ({ RouterOSClient: DefaultRouterOSClient } = require('routeros-client'));
    }
    return DefaultRouterOSClient;
}

const DEFAULT_CONNECT_TIMEOUT_MS = 3500;
const DEFAULT_COMMAND_TIMEOUT_MS = 12000;
const DEFAULT_KEEPALIVE_INTERVAL_MS = 60 * 1000; // 60 detik
const DEFAULT_IDLE_PROBE_MS = 55 * 1000;
const MAX_IDLE_KEEPALIVE_FAILURES = 3;

function parseRouterConfig(areaOrConfig) {
    if (!areaOrConfig || typeof areaOrConfig !== 'object') {
        throw new Error('Mikrotik credentials incomplete');
    }

    let rawHost = '';
    let rawPort = areaOrConfig.port;

    if (areaOrConfig.routerIp && typeof areaOrConfig.routerIp === 'string') {
        const trimmed = areaOrConfig.routerIp.trim();
        const lastColon = trimmed.lastIndexOf(':');
        if (lastColon > 0 && trimmed.indexOf(']') === -1) {
            rawHost = trimmed.slice(0, lastColon).trim();
            if (!rawPort) rawPort = trimmed.slice(lastColon + 1).trim();
        } else {
            rawHost = trimmed;
        }
    } else if (areaOrConfig.host && typeof areaOrConfig.host === 'string') {
        rawHost = areaOrConfig.host.trim();
    }

    const user = String(areaOrConfig.mikrotikUser ?? areaOrConfig.user ?? '').trim();
    const password = String(areaOrConfig.mikrotikPassword ?? areaOrConfig.password ?? '');
    const parsedPort = parseInt(rawPort, 10);
    const port = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 8728;

    if (!rawHost || !user || !password) {
        throw new Error('Mikrotik credentials incomplete');
    }

    const credHash = crypto
        .createHash('sha256')
        .update(`${rawHost}|${port}|${user}|${password}`)
        .digest('hex')
        .slice(0, 16);

    return {
        host: rawHost,
        port,
        user,
        password,
        key: `${rawHost}:${port}|${user}|${credHash}`,
        hostPort: `${rawHost}:${port}`,
        label: `${rawHost}:${port} (${user})`
    };
}

function isConnectionError(err) {
    if (!err) return false;
    const code = String(err.code || err.errno || '').toUpperCase();
    const msg = String(err.message || err || '').toLowerCase();
    const connectionCodes = new Set([
        'ECONNRESET',
        'EPIPE',
        'ETIMEDOUT',
        'ECONNREFUSED',
        'EHOSTUNREACH',
        'ENETUNREACH',
        'ERR_SOCKET_CLOSED',
        'SOCKTMOUT',
        'CANTLOGIN',
        '-104'
    ]);
    if (connectionCodes.has(code)) return true;

    return (
        msg.includes('econnreset') ||
        msg.includes('epipe') ||
        msg.includes('timed out') ||
        msg.includes('timeout') ||
        msg.includes('etimedout') ||
        msg.includes('econnrefused') ||
        msg.includes('ehostunreach') ||
        msg.includes('enetunreach') ||
        msg.includes('not connected') ||
        msg.includes('socket') ||
        msg.includes('closed') ||
        msg.includes('disconnect') ||
        msg.includes('broken pipe') ||
        msg.includes('channel') ||
        msg.includes('-104')
    );
}

function isUnderlyingClientDisconnected(client) {
    if (!client) return true;
    try {
        if (typeof client.connected === 'boolean' && !client.connected) {
            return true;
        }
        const inner = client.client || client.api;
        if (inner) {
            if (typeof inner.connected === 'boolean' && !inner.connected) {
                return true;
            }
            if (inner.sock && (inner.sock.destroyed || inner.sock.readyState === 'closed')) {
                return true;
            }
        }
    } catch (_) {
        return true;
    }
    return false;
}

function withTimeout(promise, timeoutMs, timeoutMessage) {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
    });
    return Promise.race([
        Promise.resolve(promise).finally(() => clearTimeout(timer)),
        timeoutPromise
    ]);
}

class MikrotikConnectionPool {
    constructor(options = {}) {
        this.ClientClass = options.ClientClass || null;
        this.connectTimeoutMs = options.connectTimeoutMs || DEFAULT_CONNECT_TIMEOUT_MS;
        this.commandTimeoutMs = options.commandTimeoutMs || DEFAULT_COMMAND_TIMEOUT_MS;
        this.keepAliveIntervalMs = options.keepAliveIntervalMs || DEFAULT_KEEPALIVE_INTERVAL_MS;
        this.idleProbeMs = options.idleProbeMs || DEFAULT_IDLE_PROBE_MS;
        this.maxIdleKeepAliveFailures = options.maxIdleKeepAliveFailures || MAX_IDLE_KEEPALIVE_FAILURES;

        // Singleton map of persistent router sessions: key -> session entry
        this.sessions = new Map();
        this.isShuttingDown = false;
    }

    _getClientClass() {
        return this.ClientClass || resolveRouterOSClient();
    }

    _getOrCreateEntry(config) {
        let entry = this.sessions.get(config.key);
        if (!entry) {
            entry = {
                config,
                client: null,
                api: null,
                connected: false,
                lastActivityAt: 0,
                consecutiveKeepAliveFailures: 0,
                activeStreams: 0,
                streamDisposers: new Set(),
                queueTail: Promise.resolve(),
                pendingCount: 0,
                keepAliveTimer: null
            };
            this.sessions.set(config.key, entry);
            this._startKeepAlive(entry);
        }
        return entry;
    }

    _attachSocketListeners(entry, client) {
        const markDisconnected = (reason) => {
            // Only act if this client is still the entry's active client
            if (entry.client !== client) return;
            entry.connected = false;
            entry.api = null;
            if (reason && !this.isShuttingDown) {
                console.warn(`[MikrotikPool] Koneksi terputus (${entry.config.label}): ${reason}`);
            }
            // Notify any active WebSocket streams attached to this session
            for (const disposer of Array.from(entry.streamDisposers)) {
                try { disposer(reason || 'Connection closed'); } catch (_) {}
            }
        };

        const bindEmitter = (emitter) => {
            if (!emitter || typeof emitter.on !== 'function') return;
            emitter.on('close', () => markDisconnected('socket closed'));
            emitter.on('error', (err) => markDisconnected(err && err.message ? err.message : 'socket error'));
        };

        bindEmitter(client);
        if (client.client && client.client !== client) {
            bindEmitter(client.client);
        }
    }

    _teardownClient(entry) {
        const oldClient = entry.client;
        entry.connected = false;
        entry.api = null;
        entry.client = null;

        for (const disposer of Array.from(entry.streamDisposers)) {
            try { disposer('Connection reset'); } catch (_) {}
        }
        entry.streamDisposers.clear();
        entry.activeStreams = 0;

        if (oldClient) {
            try { oldClient.close(); } catch (_) {}
        }
    }

    async _connectEntry(entry, timeoutMs) {
        if (this.isShuttingDown) {
            throw new Error('Server is shutting down');
        }

        // Clean up any stale client before opening a fresh persistent session
        if (entry.client) {
            this._teardownClient(entry);
        }

        const ClientCtor = this._getClientClass();
        const effectiveTimeout = timeoutMs || this.connectTimeoutMs;
        const client = new ClientCtor({
            host: entry.config.host,
            user: entry.config.user,
            password: entry.config.password,
            port: entry.config.port,
            timeout: effectiveTimeout,
            keepalive: true
        });

        let timedOut = false;
        let timerId;

        const timeoutPromise = new Promise((_, reject) => {
            timerId = setTimeout(() => {
                timedOut = true;
                reject(new Error('Connection timed out'));
            }, effectiveTimeout);
        });

        const connectPromise = Promise.resolve(client.connect());
        connectPromise.catch(() => {}); // Prevent unhandled rejection if timeout wins

        try {
            const api = await Promise.race([
                connectPromise.then((connectedApi) => {
                    clearTimeout(timerId);
                    if (timedOut || this.isShuttingDown) {
                        try { client.close(); } catch (_) {}
                        throw new Error(this.isShuttingDown ? 'Server is shutting down' : 'Connection timed out');
                    }
                    return connectedApi;
                }),
                timeoutPromise
            ]);

            entry.client = client;
            entry.api = api;
            entry.connected = true;
            entry.lastActivityAt = Date.now();
            entry.consecutiveKeepAliveFailures = 0;
            this._attachSocketListeners(entry, client);

            console.log(`[MikrotikPool] Persistent session aktif: ${entry.config.label}`);
            return api;
        } catch (err) {
            clearTimeout(timerId);
            try { client.close(); } catch (_) {}
            entry.client = null;
            entry.api = null;
            entry.connected = false;
            throw err;
        }
    }

    _isEntryAlive(entry) {
        if (!entry || !entry.connected || !entry.api || !entry.client) {
            return false;
        }
        return !isUnderlyingClientDisconnected(entry.client);
    }

    async _probeIdentity(entry, timeoutMs = 4000) {
        if (!entry.api) throw new Error('Not connected');
        const idMenu = entry.api.menu('/system/identity');
        await withTimeout(idMenu.get(), timeoutMs, 'Keep-alive identity probe timed out');
        entry.lastActivityAt = Date.now();
        entry.consecutiveKeepAliveFailures = 0;
    }

    async _ensureConnected(entry, connectTimeoutMs) {
        if (this._isEntryAlive(entry)) {
            const idleMs = Date.now() - entry.lastActivityAt;
            if (idleMs >= this.idleProbeMs && entry.activeStreams === 0) {
                try {
                    await this._probeIdentity(entry, Math.min(connectTimeoutMs || this.connectTimeoutMs, 4000));
                    return entry.api;
                } catch (probeErr) {
                    console.warn(`[MikrotikPool] Probe gagal (${entry.config.label}), reconnecting: ${probeErr.message}`);
                    this._teardownClient(entry);
                }
            } else {
                return entry.api;
            }
        }
        return await this._connectEntry(entry, connectTimeoutMs);
    }

    /**
     * Serialized per-router FIFO command queue (mutex lock).
     * Guarantees no two commands collide on the same RouterOS socket.
     */
    _enqueue(entry, taskFn) {
        entry.pendingCount += 1;
        const runTask = async () => {
            try {
                return await taskFn();
            } finally {
                entry.pendingCount = Math.max(0, entry.pendingCount - 1);
            }
        };

        const resultPromise = entry.queueTail.then(runTask, runTask);
        // Keep queue chain alive regardless of individual command rejections
        entry.queueTail = resultPromise.then(() => {}, () => {});
        return resultPromise;
    }

    _startKeepAlive(entry) {
        if (entry.keepAliveTimer || this.keepAliveIntervalMs <= 0) return;
        entry.keepAliveTimer = setInterval(() => {
            if (this.isShuttingDown) return;
            if (!this.sessions.has(entry.config.key)) return;
            if (!entry.connected || !entry.api) return;
            if (entry.pendingCount > 0) return; // Already busy with real commands

            const idleMs = Date.now() - entry.lastActivityAt;
            const minIdleMs = Math.max(Math.floor(this.keepAliveIntervalMs * 0.8), this.keepAliveIntervalMs - 5000);
            if (idleMs < minIdleMs) {
                return;
            }

            this._enqueue(entry, async () => {
                if (this.isShuttingDown || !this._isEntryAlive(entry)) return;
                try {
                    await this._probeIdentity(entry, 4000);
                } catch (err) {
                    entry.consecutiveKeepAliveFailures += 1;
                    console.warn(`[MikrotikPool] Keep-alive gagal #${entry.consecutiveKeepAliveFailures} (${entry.config.label}): ${err.message}`);
                    this._teardownClient(entry);

                    // If router stays unreachable while idle and unused, release timer until next request
                    if (entry.consecutiveKeepAliveFailures >= this.maxIdleKeepAliveFailures && entry.activeStreams === 0 && entry.pendingCount <= 1) {
                        this._removeEntry(entry.config.key);
                    }
                }
            }).catch(() => {});
        }, this.keepAliveIntervalMs);

        if (typeof entry.keepAliveTimer.unref === 'function') {
            entry.keepAliveTimer.unref();
        }
    }

    _removeEntry(key) {
        const entry = this.sessions.get(key);
        if (!entry) return;
        if (entry.keepAliveTimer) {
            clearInterval(entry.keepAliveTimer);
            entry.keepAliveTimer = null;
        }
        this._teardownClient(entry);
        this.sessions.delete(key);
    }

    /**
     * Execute an API command against a router's persistent session.
     * - Serialized via per-router command queue (zero race conditions)
     * - Checks connection status and auto-reconnects if disconnected/stale
     * - Automatically reconnects and retries once on connection/socket failure
     * - Never closes the persistent connection after the command completes
     */
    async execute(areaOrConfig, commandFn, options = {}) {
        if (this.isShuttingDown) {
            throw new Error('Server is shutting down');
        }
        const config = parseRouterConfig(areaOrConfig);
        const entry = this._getOrCreateEntry(config);
        const connectTimeoutMs = options.connectTimeoutMs || this.connectTimeoutMs;
        const commandTimeoutMs = options.commandTimeoutMs || this.commandTimeoutMs;
        const allowRetry = options.retryOnDisconnect !== false;

        return this._enqueue(entry, async () => {
            let api = await this._ensureConnected(entry, connectTimeoutMs);

            try {
                const result = await withTimeout(
                    commandFn(api),
                    commandTimeoutMs,
                    'Mikrotik command timed out'
                );
                entry.lastActivityAt = Date.now();
                return result;
            } catch (err) {
                if (!allowRetry || !isConnectionError(err) || this.isShuttingDown) {
                    if (isConnectionError(err)) {
                        this._teardownClient(entry);
                    }
                    throw err;
                }

                // Auto-reconnect & retry once cleanly
                console.warn(`[MikrotikPool] Error koneksi pada ${entry.config.label} (${err.message}), mencoba reconnect...`);
                this._teardownClient(entry);
                api = await this._connectEntry(entry, connectTimeoutMs);

                try {
                    const retryResult = await withTimeout(
                        commandFn(api),
                        commandTimeoutMs,
                        'Mikrotik command timed out'
                    );
                    entry.lastActivityAt = Date.now();
                    return retryResult;
                } catch (retryErr) {
                    if (isConnectionError(retryErr)) {
                        this._teardownClient(entry);
                    }
                    throw retryErr;
                }
            }
        });
    }

    /**
     * Open a persistent multiplexed RouterOS stream (e.g. WebSocket monitor-traffic)
     * on top of the router's persistent session without closing the socket on release.
     */
    async openStream(areaOrConfig, setupStreamFn, options = {}) {
        if (this.isShuttingDown) {
            throw new Error('Server is shutting down');
        }
        const config = parseRouterConfig(areaOrConfig);
        const entry = this._getOrCreateEntry(config);
        const connectTimeoutMs = options.connectTimeoutMs || this.connectTimeoutMs;
        const onDisconnect = typeof options.onDisconnect === 'function' ? options.onDisconnect : null;

        return this._enqueue(entry, async () => {
            const api = await this._ensureConnected(entry, connectTimeoutMs);
            const stream = await setupStreamFn(api);
            entry.activeStreams += 1;
            entry.lastActivityAt = Date.now();

            let released = false;
            const disconnectHandler = (reason) => {
                if (released) return;
                released = true;
                entry.activeStreams = Math.max(0, entry.activeStreams - 1);
                entry.streamDisposers.delete(disconnectHandler);
                try { if (stream && typeof stream.stop === 'function') stream.stop(); } catch (_) {}
                if (onDisconnect) {
                    try { onDisconnect(reason); } catch (_) {}
                }
            };
            entry.streamDisposers.add(disconnectHandler);

            const release = () => {
                if (released) return;
                released = true;
                entry.activeStreams = Math.max(0, entry.activeStreams - 1);
                entry.streamDisposers.delete(disconnectHandler);
                entry.lastActivityAt = Date.now();
                try { if (stream && typeof stream.stop === 'function') stream.stop(); } catch (_) {}
                // Intentionally DO NOT close entry.client — persistent session remains alive!
            };

            return { stream, release, entryLabel: entry.config.label };
        });
    }

    /**
     * Invalidate and close any cached persistent session matching an updated/deleted router.
     */
    invalidateRouter(areaOrConfig) {
        if (!areaOrConfig) return;
        let exactKey = null;
        try {
            exactKey = parseRouterConfig(areaOrConfig).key;
        } catch (_) {}

        if (exactKey) {
            if (this.sessions.has(exactKey)) {
                const entry = this.sessions.get(exactKey);
                console.log(`[MikrotikPool] Invalidasi sesi lama untuk ${entry.config.label}`);
                this._removeEntry(exactKey);
            }
            return;
        }

        const targetHostPort = (() => {
            if (areaOrConfig.routerIp && typeof areaOrConfig.routerIp === 'string') {
                const trimmed = areaOrConfig.routerIp.trim();
                const lastColon = trimmed.lastIndexOf(':');
                if (lastColon > 0 && trimmed.indexOf(']') === -1) {
                    const h = trimmed.slice(0, lastColon).trim();
                    const p = parseInt(trimmed.slice(lastColon + 1).trim(), 10) || 8728;
                    return `${h}:${p}`;
                }
                return `${trimmed}:8728`;
            }
            if (areaOrConfig.host) {
                return `${String(areaOrConfig.host).trim()}:${parseInt(areaOrConfig.port, 10) || 8728}`;
            }
            return null;
        })();

        for (const [key, entry] of Array.from(this.sessions.entries())) {
            if (targetHostPort && entry.config.hostPort === targetHostPort) {
                console.log(`[MikrotikPool] Invalidasi sesi lama untuk ${entry.config.label}`);
                this._removeEntry(key);
            }
        }
    }

    /**
     * Clean Shutdown: close all persistent MikroTik API sessions on process termination.
     */
    async closeAll() {
        if (this.isShuttingDown && this.sessions.size === 0) return;
        this.isShuttingDown = true;
        const count = this.sessions.size;
        if (count > 0) {
            console.log(`[MikrotikPool] Clean shutdown: menutup ${count} sesi persisten MikroTik...`);
        }
        for (const key of Array.from(this.sessions.keys())) {
            this._removeEntry(key);
        }
    }

    /**
     * Non-sensitive diagnostics of active persistent connections.
     */
    getStats() {
        const list = [];
        for (const entry of this.sessions.values()) {
            list.push({
                router: entry.config.hostPort,
                user: entry.config.user,
                connected: this._isEntryAlive(entry),
                pendingCommands: entry.pendingCount,
                activeStreams: entry.activeStreams,
                lastActivityAt: entry.lastActivityAt ? new Date(entry.lastActivityAt).toISOString() : null
            });
        }
        return {
            totalSessions: list.length,
            activeConnected: list.filter((s) => s.connected).length,
            sessions: list
        };
    }
}

// Export a process-wide Singleton instance + class/helpers for testing
const mikrotikPool = new MikrotikConnectionPool();

module.exports = mikrotikPool;
module.exports.MikrotikConnectionPool = MikrotikConnectionPool;
module.exports.parseRouterConfig = parseRouterConfig;
module.exports.isConnectionError = isConnectionError;
