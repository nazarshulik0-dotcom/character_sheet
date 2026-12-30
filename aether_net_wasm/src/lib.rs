use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct AetherNetStabilizer {
    rtt_samples: Vec<f32>,
    max_samples: usize,
    packet_drops: u32,
    relay_switches: u32,
    last_mode: u8, // 0 = p2p_ok, 1 = hybrid_relay, 2 = force_relay
    last_relay_change_ms: f64,
    cooldown_ms: f64,
}

#[wasm_bindgen]
impl AetherNetStabilizer {
    #[wasm_bindgen(constructor)]
    pub fn new(max_samples: usize, cooldown_ms: f64) -> Self {
        let cap = if max_samples < 8 { 8 } else { max_samples };
        Self {
            rtt_samples: Vec::with_capacity(cap),
            max_samples: cap,
            packet_drops: 0,
            relay_switches: 0,
            last_mode: 0,
            last_relay_change_ms: 0.0,
            cooldown_ms: if cooldown_ms < 500.0 { 2500.0 } else { cooldown_ms },
        }
    }

    pub fn push_rtt(&mut self, rtt_ms: f32) {
        if !rtt_ms.is_finite() || rtt_ms < 0.0 {
            return;
        }
        if self.rtt_samples.len() >= self.max_samples {
            self.rtt_samples.remove(0);
        }
        self.rtt_samples.push(rtt_ms);
    }

    pub fn record_drop(&mut self, count: u32) {
        self.packet_drops = self.packet_drops.saturating_add(count);
    }

    pub fn avg_rtt_ms(&self) -> f32 {
        if self.rtt_samples.is_empty() {
            return 0.0;
        }
        let sum: f32 = self.rtt_samples.iter().sum();
        sum / (self.rtt_samples.len() as f32)
    }

    pub fn jitter_ms(&self) -> f32 {
        if self.rtt_samples.len() < 2 {
            return 0.0;
        }
        let mut acc = 0.0f32;
        for i in 1..self.rtt_samples.len() {
            acc += (self.rtt_samples[i] - self.rtt_samples[i - 1]).abs();
        }
        acc / ((self.rtt_samples.len() - 1) as f32)
    }

    /// Повертає рекомендований ліміт буфера відео-сокета в байтах
    pub fn recommended_video_buffer_bytes(&self, eco_mode: bool) -> u32 {
        let jitter = self.jitter_ms();
        let avg = self.avg_rtt_ms();
        let mut limit: u32 = if eco_mode { 32768 } else { 65536 };

        if avg > 240.0 || jitter > 85.0 || self.packet_drops > 12 {
            limit = 24576;
        } else if avg > 140.0 || jitter > 45.0 {
            limit = 49152;
        }
        limit
    }

    /// Чи варто форсувати релей (0 - ні, 1 - так), з урахуванням гістерезису
    pub fn evaluate_relay_mode(&mut self, now_ms: f64, p2p_verified: bool, buffered_bytes: u32) -> u8 {
        let jitter = self.jitter_ms();
        let avg = self.avg_rtt_ms();

        let desired: u8 = if !p2p_verified {
            1
        } else if buffered_bytes > 131072 || self.packet_drops > 25 || (avg > 320.0 && jitter > 110.0) {
            2
        } else {
            0
        };

        if desired != self.last_mode && (now_ms - self.last_relay_change_ms) >= self.cooldown_ms {
            if desired > self.last_mode {
                self.relay_switches = self.relay_switches.saturating_add(1);
            }
            self.last_mode = desired;
            self.last_relay_change_ms = now_ms;
        }

        self.last_mode
    }

    /// Експоненційний бекофф для перепідключення MQTT/RTC (мс)
    pub fn reconnect_backoff_ms(&self, attempt: u32) -> f64 {
        let exp = attempt.min(6);
        let base = 1200.0 * (2.0f64.powi(exp as i32));
        let jitter_add = (self.jitter_ms() as f64).min(1500.0) * 0.5;
        (base + jitter_add).min(20000.0)
    }

    pub fn telemetry_packed(&self) -> Vec<f32> {
        vec![
            self.avg_rtt_ms(),
            self.jitter_ms(),
            self.packet_drops as f32,
            self.relay_switches as f32,
            self.last_mode as f32,
        ]
    }
}
