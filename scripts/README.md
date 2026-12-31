# scripts

当前实际执行脚本暂时放在 `logs/`（`seed-orders.py`、`start-baseline.sh`、`collect-baseline.sh`、`measure-one.sh` 等），尚未迁移到本目录；下表是后续整理目标。

## 计划中的脚本

| 脚本 | 作用 |
|---|---|
| `prepare-source.sh` | 从课程资料复制官方代码到 `source/sky-take-out-baseline`；不覆盖已有副本 |
| `create-bench-db.sh` | 创建/重建 `sky_take_out_bench`（明确提示会清空测试库） |
| `seed-users.sh` | 造用户/地址等小表数据 |
| `seed-orders.sh` | 造 orders/order_detail（10 万/30 万） |
| `start-baseline.sh` | 启动 baseline，参数走 `config/` |
| `start-optimized.sh` | 启动优化版 |
| `measure-sql-count.sh` | 开 general log、发 1 个请求、统计 SELECT 条数 |
| `explain.sh` | 对 count/分页/明细三条 SQL 做 `EXPLAIN ANALYZE` |
| `run-history.sh` | 包装 k6，固定 pageSize/RPS/时长 |
| `sample.sh` | 1s 采样 `Com_select`/DB 状态 |

## 约定

- 所有脚本用绝对路径或 `SCRIPT_DIR`，不依赖调用者 cwd。
- 破坏性操作（建库/清空/造数）先打印目标库名并确认。
- 不把 token、密码、`source/`、`logs/` 提交。
- 每个脚本执行后把关键输出落到 `runs/<时间戳>/`。
