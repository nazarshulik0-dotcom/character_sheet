/* tslint:disable */
/* eslint-disable */

export class AetherNetStabilizer {
    free(): void;
    [Symbol.dispose](): void;
    avg_rtt_ms(): number;
    /**
     * Чи варто форсувати релей (0 - ні, 1 - так), з урахуванням гістерезису
     */
    evaluate_relay_mode(now_ms: number, p2p_verified: boolean, buffered_bytes: number): number;
    jitter_ms(): number;
    constructor(max_samples: number, cooldown_ms: number);
    push_rtt(rtt_ms: number): void;
    /**
     * Повертає рекомендований ліміт буфера відео-сокета в байтах
     */
    recommended_video_buffer_bytes(eco_mode: boolean): number;
    /**
     * Експоненційний бекофф для перепідключення MQTT/RTC (мс)
     */
    reconnect_backoff_ms(attempt: number): number;
    record_drop(count: number): void;
    telemetry_packed(): Float32Array;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_aethernetstabilizer_free: (a: number, b: number) => void;
    readonly aethernetstabilizer_avg_rtt_ms: (a: number) => number;
    readonly aethernetstabilizer_evaluate_relay_mode: (a: number, b: number, c: number, d: number) => number;
    readonly aethernetstabilizer_jitter_ms: (a: number) => number;
    readonly aethernetstabilizer_new: (a: number, b: number) => number;
    readonly aethernetstabilizer_push_rtt: (a: number, b: number) => void;
    readonly aethernetstabilizer_recommended_video_buffer_bytes: (a: number, b: number) => number;
    readonly aethernetstabilizer_reconnect_backoff_ms: (a: number, b: number) => number;
    readonly aethernetstabilizer_record_drop: (a: number, b: number) => void;
    readonly aethernetstabilizer_telemetry_packed: (a: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
