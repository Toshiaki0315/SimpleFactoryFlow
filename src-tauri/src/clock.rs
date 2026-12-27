//! 実時間から、進める刻みの数を求める。

use std::time::Duration;

use factory_core::step::TICK_SECONDS;
use serde::de::{Deserialize, Deserializer, Error};

/// 1回に取り戻す遅れの上限（秒）。スリープから戻ったときなどに、一気に進めない。
const MAX_DELAY: f64 = 0.25;

/// 再生速度。画面からは 0 / 1 / 2 で受け取る。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, type = "0 | 1 | 2"))]
pub enum Speed {
    Paused,
    Normal,
    Double,
}

impl<'de> Deserialize<'de> for Speed {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match u8::deserialize(deserializer)? {
            0 => Ok(Self::Paused),
            1 => Ok(Self::Normal),
            2 => Ok(Self::Double),
            other => Err(D::Error::custom(format!(
                "速度は 0 / 1 / 2 のどれか: {other}"
            ))),
        }
    }
}

impl Speed {
    /// 1倍速に対する倍率。
    fn factor(self) -> f64 {
        match self {
            Self::Paused => 0.0,
            Self::Normal => 1.0,
            Self::Double => 2.0,
        }
    }
}

/// 経過した実時間をためて、刻みの数に直す。
#[derive(Debug)]
pub struct Clock {
    /// 1倍速のときの、実時間に対する倍率。
    normal_speed: f64,
    /// まだ刻みにしていない、ゲーム内の時間（秒）。
    pending: f64,
}

impl Clock {
    pub fn new(normal_speed: f64) -> Self {
        Self {
            normal_speed,
            pending: 0.0,
        }
    }

    /// 実時間が `elapsed` だけ過ぎたときに、進める刻みの数を返す。端数は次に持ち越す。
    pub fn ticks(&mut self, elapsed: Duration, speed: Speed) -> u32 {
        self.pending += elapsed.as_secs_f64().min(MAX_DELAY) * self.normal_speed * speed.factor();
        let ticks = (self.pending / TICK_SECONDS).floor();
        self.pending -= ticks * TICK_SECONDS;
        ticks as u32
    }
}

#[cfg(test)]
mod tests;
