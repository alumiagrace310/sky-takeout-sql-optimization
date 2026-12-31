# bench

压测场景与运行说明。当前已有 `history-orders.js`；baseline 已用 5 VU×15s×3 跑过，50 RPS×60s 场景尚未执行。

## 第一个场景

```text
GET /user/order/historyOrders?page=1&pageSize=10
```

要求：

- 用户 token 通过 `Authorization` 传入（具体 header 以官方代码为准）；
- pageSize 固定 10；
- baseline 已用 5 VU×15s×3 跑过；若要吞吐场景，再用 `constant-arrival-rate` 50 RPS×60s，单独标注。
- 记录 p95/p99、成功数、业务返回条数；
- 同时采集 `Com_select`/DB CPU 和 `runs/` 日志。

## 后续场景

- 商家订单列表 `GET /admin/order/conditionSearch`；
- 批量查明细优化版；
- 索引版（单独变量）；
- 低/中/高三档 RPS，确认瓶颈是否变化。

## 输出

```text
runs/<时间戳>/
├── baseline/
│   ├── summary.json
│   ├── raw.json          # ignored
│   ├── sample.csv
│   └── meta.txt
└── optimized/
    └── ...
```

## 边界

- 压测对象是官方代码 + 合成数据；不要写成线上流量。
- 一次只比一个变量；不要同时换代码和换数据规模。
