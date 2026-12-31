# 用户订单历史 A：批量查明细（2026-12-04）

## 实验

接口：`GET /user/order/historyOrders?page=1&pageSize=10`

只改一个变量：把 `OrderServiceImpl.pageQuery4User` 里“每条订单一次 `getByOrderId`”改成“先收集当前页 orderIds，一次 `getByOrderIds`，再按 orderId 分组回填”。

不改 baseline、不加索引、不改数据、不加缓存；B（索引）留到下一轮单独做。

## 环境

- WSL 28 vCPU / 15 GiB；Corretto 8（`1.8.0_504`）
- optimized jar：`source/sky-take-out-optimized/sky-server/target/sky-server-1.0-SNAPSHOT.jar`
- 应用端口 `18081`；外部配置 `config/application-dev.yml`
- MySQL 8.4.13，独立库 `sky_take_out_bench`；Redis 8.10.1（未参与本接口）
- 测试用户：`userId=100001`，JWT 手动生成（secret `itheima`，header `authentication`）

## 数据

- `orders`：100,000
- `order_detail`：300,000
- `user`：1,000
- 测试用户订单：100 条；一页 10 条
- 索引：两张表仍只有 `PRIMARY(id)`；`orders.user_id/order_time`、`order_detail.order_id` 均无索引

## 方法

1. 单请求：打开 MySQL general log，确认业务 SELECT 条数；用 `performance_schema.events_statements_history_long` 抓三条 SQL 的耗时/扫描行数。
2. `EXPLAIN ANALYZE` 看 count、分页、明细 IN 查询的执行计划。
3. k6：5 VU × 15s，重复 3 轮；与 baseline 使用同一个 k6 脚本、同一个用户、同一个 `pageSize=10`。

## 结果

### 一次请求的 SQL

| SQL | 次数 | 本次采样耗时 | rows_examined | 计划 |
|---|---:|---:|---:|---|
| `SELECT count(0) FROM orders WHERE user_id=100001` | 1 | 14.2ms | 100,000 | 全表扫描 |
| `SELECT * FROM orders WHERE user_id=100001 ORDER BY order_time DESC LIMIT 10` | 1 | 54.3ms | 100,010 | 全表扫描 + 排序 |
| `SELECT * FROM order_detail WHERE order_id IN (1..10) ORDER BY id` | 1 | 72.4ms | 300,000 | 一次扫描 300k，返回 30 行 |
| **合计** | **3** | **约 156.4ms** | | |

- 业务 SELECT 从 baseline 的 **12 条降到 3 条**（-75%）。
- 明细从 baseline 的 **10 次 × 300,000 行** 变成 **1 次 × 300,000 行**。
- `Com_select` 增量 4（3 条业务 SELECT + 1 条连接/元数据开销），baseline 为 13。
- 单请求耗时样本有波动：两次采样 DB 时间分别为 149.8ms、156.4ms；表中用后一次。

### `EXPLAIN ANALYZE`

```text
count:
-> Aggregate: count(0) (actual time=19.3..19.3 rows=1)
  -> Filter: (orders.user_id = 100001) (actual time=0.147..19.3 rows=100)
    -> Table scan on orders (actual time=0.146..15.8 rows=100000)

page:
-> Limit: 10 row(s) (actual time=60.7..60.7 rows=10)
  -> Sort: orders.order_time DESC, limit input to 10 row(s) per chunk
    -> Filter: (orders.user_id = 100001) (actual time=0.0759..60.5 rows=100)
      -> Table scan on orders (actual time=0.074..56.8 rows=100000)

detail IN:
-> Filter: (order_detail.order_id in (1,2,3,4,5,6,7,8,9,10)) (actual time=0.0527..86.7 rows=30)
  -> Index scan on order_detail using PRIMARY (actual time=0.0515..76.1 rows=300000)
```

明细 IN 仍然扫 300k 行，因为没有 `order_detail(order_id)` 索引；但只扫一次，不再扫 10 次。这就是 A 的主要收益，也是下一步 B 的空间。

### k6 复测

| 轮次 | 请求数 | 失败 | avg | p95 | p99 | max |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 370 | 0 | 203.13ms | 220.22ms | 229.39ms | 238.25ms |
| 2 | 384 | 0 | 195.65ms | 208.97ms | 218.87ms | 220.63ms |
| 3 | 374 | 0 | 201.44ms | 220.01ms | 227.79ms | 236.28ms |

中位数：p95 ≈ **220.01ms**，p99 ≈ **227.79ms**，avg ≈ **201.44ms**；5 VU 下约 **24.7 请求/s**，0 失败。

### 与 baseline 对比

| 指标 | baseline | A 批量查明细 | 变化 |
|---|---:|---:|---:|
| 一次请求业务 SQL | 12 | 3 | -75% |
| 一次请求 DB 时间 | 约 662ms | 约 150–156ms | 约 -76% |
| k6 中位 p95 | 824.19ms | 220.01ms | -73.3% |
| k6 中位 p99 | 838.82ms | 227.79ms | -72.8% |
| k6 中位 avg | 805.37ms | 201.44ms | -75.0% |
| 吞吐（5 VU） | 约 6.2 req/s | 约 24.7 req/s | 约 4.0× |

### 正确性

- `page=1` 的 10 条订单 id 与每条订单的明细 id，与 baseline 的 `history-response-one.json` **逐项一致**。
- `page=2` 返回 200，10 条订单、每条 3 条明细。
- `page=11`（超出末页）返回 200、`records=[]`，没有因为拼出 `IN ()` 而 500；代码里加了 `orderIds.isEmpty()` 保护。

## 结论

A 把 N+1 的 10 次明细查询合并成 1 次，SQL 条数 12→3，DB 时间约 662ms→150ms 级，k6 p95 约 824ms→220ms。  
收益主要来自“少扫 9 次 300k 行”，而不是“明细查询本身变快”：明细 IN 仍然是一次 300k 行扫描。下一步 B 加 `order_detail(order_id)` 和 `orders(user_id, order_time)` 索引，是在 A 之外单独做的变量，不能和 A 混在同一轮归因。

## 可追问点

- 为什么 p95 没有降到 150ms？DB 时间约 150ms，HTTP 还包含 Tomcat、JSON 序列化、连接池和 k6 侧开销；单请求 curl 约 0.15s，k6 并发下 p95 约 0.22s。
- 为什么明细 IN 还扫 300k？没有 `order_detail(order_id)` 索引；`IN` 只减少查询次数，不减少单次扫描行数。
- 为什么加 `ORDER BY id`？保证同一订单内明细顺序稳定；排序发生在 30 行结果上，成本很小。
- 为什么加空页保护？PageHelper 在 `page=11` 时 `total>0` 但 `result=[]`，直接拼 `IN ()` 会 SQL 语法错误。
- A 和 B 能不能一起做？不能在同一轮做，否则无法判断 p95 的下降来自“少 9 次查询”还是“索引减少扫描”。B 应单独在 baseline 或单独 schema 上做。

## 证据

- `history-general.tsv`：general log，3 条业务 SELECT
- `history-query-times.tsv`：performance_schema 三条 SQL 的耗时/rows
- `history-explain.txt`：`EXPLAIN ANALYZE`
- `history-k6-{1,2,3}.json/.log`：3 轮 k6
- `history-response-one.json`：`page=1` 响应
- `history-response-page11.json`：超出末页响应
- `history-code.diff`：optimized 相对 baseline 的代码 diff
