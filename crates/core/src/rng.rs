//! シードから決まる乱数（SplitMix64）。

/// 乱数の生成器。同じシードなら、必ず同じ列になる。
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }

    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let z = self.0;
        let z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// 0 以上 1 未満の小数。
    pub fn unit(&mut self) -> f64 {
        // f64 が正確に表せる 53 ビットだけを使う
        (self.next() >> 11) as f64 / (1_u64 << 53) as f64
    }

    /// 0 以上 `count` 未満の整数。
    pub fn below(&mut self, count: usize) -> usize {
        ((u128::from(self.next()) * count as u128) >> 64) as usize
    }
}

#[cfg(test)]
mod tests;
