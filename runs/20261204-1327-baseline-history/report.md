# 用户订单历史 baseline（2026-12-04）

## 实验

接口：`GET /user/order/historyOrders?page=1&pageSize=10`
目标：只测 baseline，不改代码、不加索引、不加缓存；先把一次请求的 SQL 清单和耗时钉死。

## 环境

- WSL 28 vCPU / 15 GiB；Corretto 8（`1.8.0_504`）
- 官方 baseline jar：`source/sky-take-out-baseline/sky-server/target/sky-server-1.0-SNAPSHOT.jar`
- 应用端口 `18080`；外部配置 `config/application-dev.yml`
- MySQL 8.4.13，独立库 `sky_take_out_bench`；Redis 8.10.1（未参与本接口）
- 测试用户：`userId=100001`，JWT 手动生成（secret `itheima`，header `authentication`）

## 数据

- `orders`：100,000
- `order_detail`：300,000
- `user`：1,000
- 测试用户订单：100 条；一页 10 条
- 索引：两张表都只有 `PRIMARY(id)`；`orders.user_id/order_time`、`order_detail.order_id` 均无索引

## 方法

1. 单请求：打开 MySQL general log + `performance_schema.events_statements_history_long`，抓完整 SQL 和耗时。
2. `EXPLAIN ANALYZE` 看执行计划。
3. k6：5 VU × 15s，重复 3 轮；只读接口，不改数据。

## 结果

### 一次请求的 SQL

| SQL | 次数 | 约耗时 | rows_examined | 计划 |
|---|---:|---:|---:|---|
| `SELECT count(0) FROM orders WHERE user_id=100001` | 1 | 11.7ms | 100,000 | 全表扫描 |
| `SELECT * FROM orders WHERE user_id=100001 ORDER BY order_time DESC LIMIT 10` | 1 | 47.8ms | 100,010 | 全表扫描 + 排序 |
| `SELECT * FROM order_detail WHERE order_id=?` | 10 | 58–67ms/次 | 300,000/次 | 全表扫描 |

- 应用层 SQL 共 **12 条**：1 count + 1 page + 10 次明细查询。
- 这 12 条 SQL 的 DB 时间合计约 **662ms**；单请求 curl `time_total=0.692s`。
- `Com_select` 增量 13（12 条应用 SELECT + 1 条连接/元数据开销）。
- 明细查询占了大头：10 次 × 约 60ms ≈ **603ms**。

### `EXPLAIN ANALYZE`

```text
count:
-> Aggregate: count(0) (actual time=14.8..14.8 rows=1)
  -> Filter: (orders.user_id = 100001) (actual time=0.0925..14.8 rows=100)
    -> Table scan on orders (actual time=0.0913..12.2 rows=100000)

page:
-> Limit: 10 row(s) (actual time=49.8..49.8 rows=10)
  -> Sort: orders.order_time DESC, limit input to 10 row(s) per chunk
    -> Filter: (orders.user_id = 100001) (actual time=0.044..49.8 rows=100)
      -> Table scan on orders (actual time=0.0426..47 rows=100000)

detail:
-> Filter: (order_detail.order_id = 1) (actual time=0.0467..70.3 rows=3)
  -> Table scan on order_detail (actual time=0.0451..62.1 rows=300000)
```

### k6 接口基线

| 轮次 | 请求数 | 失败 | avg | p95 | p99 | max |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 95 | 0 | 819.35ms | 850.06ms | 854.61ms | 860.04ms |
| 2 | 95 | 0 | 805.37ms | 824.19ms | 838.82ms | 852.32ms |
| 3 | 95 | 0 | 796.82ms | 816.45ms | 820.02ms | 822.66ms |

中位数：p95 ≈ **824ms**，p99 ≈ **839ms**，avg ≈ **805ms**；5 VU 下约 6.2 请求/s，0 失败。

## 结论

baseline 的瓶颈不是“某一条 SQL 绝对慢”，而是：

1. **N+1**：一页 10 条订单，逐条查 `order_detail`，10 次全表扫描 300k 行；
2. `orders` 的 count 和分页也都没有索引，各扫 100k 行；
3. 明细查询单次约 60ms，10 次叠加后占一次请求 DB 时间的 90% 左右。

这次没有改任何代码、索引、缓存或数据；数字只代表当前 baseline。

## 下一步（仍未执行）

一次只改一个变量：

- A：把 10 次明细查询改成一次 `WHERE order_id IN (...)`，先看 SQL 条数和总 DB 时间；
- B：给 `order_detail(order_id)`、`orders(user_id, order_time)` 加索引，分别看单条 SQL 和执行计划；
- 不在同一轮同时做 A+B。

## 证据

- `history-general.tsv`：general log
- `history-performance.tsv`：performance_schema 逐条耗时/rows
- `history-explain.txt`：EXPLAIN ANALYZE
- `history-k6-{1,2,3}.json/.log`：3 轮 k6
- `meta.txt`：数据量与索引
