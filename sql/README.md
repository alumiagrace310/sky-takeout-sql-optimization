# sql

本目录只放测试库 `sky_take_out_bench` 的 schema/造数/测量 SQL。当前尚未落 SQL 文件；实际造数脚本是 `logs/seed-orders.py`，下表是后续整理目标。

## 计划文件

| 文件 | 作用 |
|---|---|
| `schema.sql` | 从官方 `day01/数据库/sky.sql` 复制到独立库（或直接 source） |
| `seed-orders.sql` | 生成 100,000 orders + 300,000 order_detail 的合成数据 |
| `seed-users.sql` | 测试用户/地址，至少 1 个可用登录 |
| `explain-baseline.sql` | count、分页、明细三条 SQL 的 `EXPLAIN ANALYZE` |
| `measure.sql` | `Com_select`、行数、索引检查 |

## 安全边界

- 只连 `sky_take_out_bench`。
- 不清空、不修改现有 `sky_take_out`。
- 造数脚本先 `SELECT DATABASE()` 并断言库名，否则退出。
- 数据是合成的，报告必须写明。

## 数据规模

- `orders`：100,000
- `order_detail`：300,000（每单约 3 条）
- `user`：1,000（至少 1 个测试用户）
- 订单时间分布在最近 30 天，状态覆盖待接单/已完成等。
