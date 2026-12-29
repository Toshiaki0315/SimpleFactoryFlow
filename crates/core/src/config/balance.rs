use std::collections::BTreeMap;

use serde::Deserialize;

use super::error::{ConfigError, require, require_positive};
use crate::node::NodeKind;

/// `balance.json` の内容。時間は秒、長さは盤面の px。
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Balance {
    /// 1倍速のとき、実時間に対してゲーム内の時間が進む倍率。
    pub normal_speed: f64,
    pub world_width: f64,
    pub world_height: f64,
    pub day_seconds: f64,
    pub days_per_week: u32,
    pub overflow_duration: f64,
    pub overflow_cooldown_rate: f64,
    /// 過密ゲージがこの割合を超えたら警告する。
    pub overflow_warning_ratio: f64,
    /// ラインの効果を見始める、送り元の保管数。
    pub relief_min_stored: u32,
    /// 引いたときの保管数がこの割合以下に減ったら、効いたとみなす。
    pub relief_ratio: f64,
    /// ラインの効果を見る時間。
    pub relief_seconds: f64,
    pub dispatch_interval: f64,
    pub base_belt_speed: f64,
    pub stock_unit_pixels: f64,
    pub initial_conveyor_stock: u32,
    pub initial_max_connections: u32,
    pub weekly_conveyor_stock: u32,
    pub weekly_max_connections: u32,
    pub upgrade_conveyor_stock: u32,
    pub upgrade_belt_speed_multiplier: f64,
    /// 高速コンベアで下がる、ラインに使う残量の倍率。
    pub upgrade_line_cost_multiplier: f64,
    pub upgrade_process_speed_multiplier: f64,
    /// 追加出荷トラックで増える、出荷1か所あたりのトラックの台数。
    pub upgrade_trucks: u32,
    pub upgrade_max_cap: u32,
    pub default_max_cap: u32,
    pub shipping_max_cap: u32,
    pub node_spawn_interval_seconds: f64,
    pub node_spawn_interval_min: f64,
    pub node_spawn_weekly_reduction: f64,
    /// ノードが出る前に、種類と位置を予告する時間。
    pub spawn_preview_seconds: f64,
    pub spawn_min_capacity_ratio: f64,
    /// 通る工程ごとの、抽選の重み。
    pub spawn_weights: BTreeMap<NodeKind, u32>,
    /// 通る工程ごとの、出す範囲。
    pub spawn_areas: BTreeMap<NodeKind, Area>,
    pub spawn_min_distance: f64,
    /// 新しいノードの中心を、ラインから離す距離。
    pub spawn_line_clearance: f64,
    /// ノードの見た目が占める範囲。中心から見た位置で表す。図形、名札、保管中の物資に分ける。
    pub node_footprint: Vec<Area>,
    pub spawn_max_attempts: u32,
    pub spawn_supply_interval: f64,
    pub spawn_process_interval: f64,
    /// 組立を通らない難易度では、置かない。
    #[serde(default)]
    pub spawn_assembly_interval: Option<f64>,
    pub spawn_packing_interval: f64,
    /// 納品のトラックが、1台で積んで来る数。
    pub supply_truck_load: u32,
    /// 集荷のトラックが、1回に積める数。
    pub truck_capacity: u32,
    /// 出荷の能力を見積もるときの、積める数に対する、実際に積む数の割合。
    pub truck_load_ratio: f64,
    /// 1台の集荷のトラックが来る間隔。
    pub truck_interval: f64,
    /// 出荷1か所あたりの、最初のトラックの台数。
    pub initial_trucks: u32,
    pub supply_interval_min: f64,
    /// 限界に挑戦の間の、仕入れの間隔の下限。
    pub challenge_supply_interval_min: f64,
}

impl Balance {
    /// `flow` は、この設定で物資の通る工程。
    pub(super) fn validate(&self, flow: &[NodeKind]) -> Result<(), ConfigError> {
        for (field, value) in [
            ("normalSpeed", self.normal_speed),
            ("worldWidth", self.world_width),
            ("worldHeight", self.world_height),
            ("daySeconds", self.day_seconds),
            ("daysPerWeek", self.days_per_week.into()),
            ("overflowDuration", self.overflow_duration),
            ("reliefMinStored", self.relief_min_stored.into()),
            ("reliefSeconds", self.relief_seconds),
            ("dispatchInterval", self.dispatch_interval),
            ("baseBeltSpeed", self.base_belt_speed),
            ("stockUnitPixels", self.stock_unit_pixels),
            ("defaultMaxCap", self.default_max_cap.into()),
            ("shippingMaxCap", self.shipping_max_cap.into()),
            ("nodeSpawnIntervalSeconds", self.node_spawn_interval_seconds),
            ("nodeSpawnIntervalMin", self.node_spawn_interval_min),
            ("spawnMaxAttempts", self.spawn_max_attempts.into()),
            ("spawnSupplyInterval", self.spawn_supply_interval),
            ("spawnProcessInterval", self.spawn_process_interval),
            ("spawnPackingInterval", self.spawn_packing_interval),
            ("supplyTruckLoad", self.supply_truck_load.into()),
            ("truckCapacity", self.truck_capacity.into()),
            ("truckLoadRatio", self.truck_load_ratio),
            ("truckInterval", self.truck_interval),
            ("initialTrucks", self.initial_trucks.into()),
            ("supplyIntervalMin", self.supply_interval_min),
            (
                "challengeSupplyIntervalMin",
                self.challenge_supply_interval_min,
            ),
        ] {
            require_positive(field, value)?;
        }

        for (field, value) in [
            ("overflowCooldownRate", self.overflow_cooldown_rate),
            ("overflowWarningRatio", self.overflow_warning_ratio),
            ("reliefRatio", self.relief_ratio),
            ("nodeSpawnWeeklyReduction", self.node_spawn_weekly_reduction),
            ("spawnPreviewSeconds", self.spawn_preview_seconds),
            ("spawnMinCapacityRatio", self.spawn_min_capacity_ratio),
            ("spawnMinDistance", self.spawn_min_distance),
            ("spawnLineClearance", self.spawn_line_clearance),
        ] {
            require(value >= 0.0, field, "0 以上の値が必要です")?;
        }

        require(
            self.overflow_warning_ratio < 1.0,
            "overflowWarningRatio",
            "満了する前に警告できるように、1 未満の値が必要です",
        )?;
        require(
            self.relief_ratio < 1.0,
            "reliefRatio",
            "減ったことを見分けられるように、1 未満の値が必要です",
        )?;

        require(
            self.truck_load_ratio <= 1.0,
            "truckLoadRatio",
            "積める数を超えないように、1 以下の値が必要です",
        )?;

        for (field, value) in [
            (
                "upgradeBeltSpeedMultiplier",
                self.upgrade_belt_speed_multiplier,
            ),
            (
                "upgradeProcessSpeedMultiplier",
                self.upgrade_process_speed_multiplier,
            ),
        ] {
            require(
                value >= 1.0,
                field,
                "遅くならないように、1 以上の値が必要です",
            )?;
        }

        require_positive(
            "upgradeLineCostMultiplier",
            self.upgrade_line_cost_multiplier,
        )?;
        require(
            self.upgrade_line_cost_multiplier <= 1.0,
            "upgradeLineCostMultiplier",
            "高くならないように、1 以下の値が必要です",
        )?;

        for (field, min, normal) in [
            (
                "nodeSpawnIntervalMin",
                self.node_spawn_interval_min,
                self.node_spawn_interval_seconds,
            ),
            (
                "supplyIntervalMin",
                self.supply_interval_min,
                self.spawn_supply_interval,
            ),
        ] {
            require(min <= normal, field, "最初の間隔以下の値が必要です")?;
        }
        self.validate_challenge()?;
        require(
            self.spawn_preview_seconds <= self.node_spawn_interval_min,
            "spawnPreviewSeconds",
            "前のノードが出てから予告できるように、nodeSpawnIntervalMin 以下の値が必要です",
        )?;

        for (field, matches) in [
            ("spawnWeights", self.spawn_weights.keys().eq(flow)),
            ("spawnAreas", self.spawn_areas.keys().eq(flow)),
            (
                "spawnAssemblyInterval",
                self.spawn_assembly_interval.is_some() == flow.contains(&NodeKind::Assembly),
            ),
        ] {
            require(matches, field, "通る工程の分だけが必要です")?;
        }
        if let Some(interval) = self.spawn_assembly_interval {
            require_positive("spawnAssemblyInterval", interval)?;
        }

        // 直前に仕入れが出ると仕入れを除いて抽選するため、後工程だけで抽選できる必要がある
        require(
            self.spawn_weights
                .iter()
                .any(|(&kind, &weight)| kind != NodeKind::Supply && weight > 0),
            "spawnWeights",
            "後工程のどれかに 0 より大きい重みが必要です",
        )?;

        for (kind, area) in &self.spawn_areas {
            require(
                area.is_ordered()
                    && self.contains(area.min_x, area.min_y)
                    && self.contains(area.max_x, area.max_y),
                &format!("spawnAreas.{}", format!("{kind:?}").to_uppercase()),
                "盤面の中で、最小が最大以下になる範囲が必要です",
            )?;
        }
        require(
            self.node_footprint.iter().all(Area::is_ordered),
            "nodeFootprint",
            "最小が最大以下になる範囲が必要です",
        )
    }

    /// 限界に挑戦が、ふだんより速くなり、いつかは必ず終わることを確かめる。
    fn validate_challenge(&self) -> Result<(), ConfigError> {
        let field = "challengeSupplyIntervalMin";
        let interval = self.challenge_supply_interval_min;
        require(
            interval <= self.supply_interval_min,
            field,
            "supplyIntervalMin 以下の値が必要です",
        )?;
        // 満杯の仕入れは、1個送り出してから次のトラックが来るまでの間だけ空く。送り出しは、ラインの数に
        // よらず `dispatch_interval` ごとに1個なので、空いている割合は、最大で「トラックの間隔 ÷
        // dispatch_interval」になる。その間にゲージが減る量より、残りの間に進む量のほうが多ければ、
        // いつかは満了する
        let delivery = interval * f64::from(self.supply_truck_load);
        require(
            delivery * (1.0 + self.overflow_cooldown_rate) < self.dispatch_interval,
            field,
            "いつかはパンクするように、dispatchInterval ÷ (supplyTruckLoad × (1 + overflowCooldownRate)) 未満の値が必要です",
        )
    }

    /// 盤面の中にある座標か。
    pub(super) fn contains(&self, x: f64, y: f64) -> bool {
        (0.0..=self.world_width).contains(&x) && (0.0..=self.world_height).contains(&y)
    }
}

/// 四角い範囲。
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Area {
    pub min_x: f64,
    pub max_x: f64,
    pub min_y: f64,
    pub max_y: f64,
}

impl Area {
    /// 最小が最大以下になっているか。
    fn is_ordered(&self) -> bool {
        self.min_x <= self.max_x && self.min_y <= self.max_y
    }

    /// `other` を `(dx, dy)` だけずらした範囲と重なるか。接するだけなら重ならない。
    pub(crate) fn overlaps(&self, other: &Self, dx: f64, dy: f64) -> bool {
        self.min_x < other.max_x + dx
            && other.min_x + dx < self.max_x
            && self.min_y < other.max_y + dy
            && other.min_y + dy < self.max_y
    }
}
