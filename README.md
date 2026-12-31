# sky-takeout-sql-optimization

> **出处与声明**：本仓库是基于黑马程序员（传智教育）公开课程《苍穹外卖》官方完整版代码所做的慢查询诊断学习实验，仅包含实验文档、脚本、diff 与结果，不包含官方完整源码。课程原始代码、文档及素材的版权归原课程方及原作者所有；本仓库仅供个人学习与技术交流，不用于商业用途，未添加开源许可证（LICENSE）。若权利人认为内容侵犯了您的合法权益，请通过 GitHub Issue 联系我，我会尽快核实并删除。文中数字均为本地学习实验条件下的测量结果，不代表线上性能。

**《苍穹外卖》订单历史接口 · N+1 慢查询优化实验**

只改一个变量：把循环里 10 次 `order_detail` 查询合并成 1 次 `IN` 批量查询。  
一次请求的 SQL **12 → 3 条**，DB 侧约 **662 → 150–156 ms**，本地 k6 p95 **824.19 → 220.01 ms（-73.3%）**。

> **边界**：课程项目 + 个人实验；本地 WSL 单机 + 合成数据；只做变量 A —— **没加索引、没加缓存、没改分页**。

## 0. 仓库导览

```text
sky-takeout-sql-optimization/
├── README.md                  # 本文件：结论、改动、环境、复现与边界
├── doc/
│   ├── 实验计划.md             # 数据设计、测量方法、变量 A/B 划分、验收与风险
│   ├── TODO.md                # 阶段 0–4 进度
│   └── 慢查询候选.md           # 静态检查盘点的 8 条慢查询候选
├── bench/
│   ├── README.md              # 压测口径：pageSize=10、p95/p99/成功数
│   └── history-orders.js      # k6 压测脚本
├── runs/
│   ├── README.md
│   ├── 20261204-1327-baseline-history/   # 基线：report + explain + general + k6 三轮 + 样本
│   ├── 20261204-2247-a-history/          # 变量 A 第一轮（无 report.md）
│   └── 20261204-2250-a-history/          # 变量 A 正式轮：report + diff + explain + k6 三轮 + 样本
├── scripts/README.md          # 计划脚本表（执行脚本未提交，见第 5 节）
└── sql/README.md              # 计划 SQL 表 + 安全边界（当前没有落地 .sql）
```

先看哪里：

- 只想看结论 → 第 2 节；
- 想看代码改动 → `runs/20261204-2250-a-history/history-code.diff`；
- 想看完整报告与测量条件 → `runs/20261204-2250-a-history/report.md`。

## 1. 这是什么

- **被测接口**：课程官方完整版 `sky-take-out`（day12）的 `GET /user/order/historyOrders`，参数 `userId` / `page` / `pageSize`。
- **起因**：一次请求要发 12 条 SQL（1 条 count + 1 条分页 + 10 条订单明细），DB 侧耗时约 662 ms，其中 10 条明细占约 603 ms。
- **做法**：只改一处——把循环里逐单查明细改成一次 `WHERE order_id IN (...)`，SQL 从 12 条降到 3 条。
- **范围**：课程官方源码不在本仓库（本地只读参照 `sky-takeout/official-backend`，实验工作副本在 `sky-takeout/sql-optimized/source/`）。

```mermaid
flowchart LR
  subgraph base["基线：12 条 SQL / 次"]
    B1["count(*)"] --> B2["分页查询 10 单"] --> B3["循环 10 次：逐单查明细"]
  end
  subgraph opt["变量 A：3 条 SQL / 次"]
    A1["count(*)"] --> A2["分页查询 10 单"] --> A3["1 次 IN：批量查 10 单明细"]
  end
```

## 2. 结论

| 指标 | 基线（官方原样） | 变量 A（批量查明细） | 变化 |
|---|---:|---:|---:|
| 一次请求的 SQL 条数 | 12 | 3 | -75% |
| DB 侧耗时（SQL 合计） | 约 662 ms | 约 150–156 ms | 约 -76% |
| k6 p95（5 VU × 15s × 3 轮取中位） | 824.19 ms | 220.01 ms | -73.3% |
| k6 p99 | 838.82 ms | 227.79 ms | -72.8% |
| k6 avg | 805.37 ms | 201.44 ms | -75.0% |
| 吞吐（5 VU） | 约 6.2 req/s | 约 24.7 req/s | 约 4.0× |
| 失败请求 | 0 | 0 | — |

- **三轮原始 p95**：基线 `850.06 / 824.19 / 816.45 ms` → 变量 A `220.22 / 208.97 / 220.01 ms`，取中位数。
- **测试口径**：本地 WSL 单机，合成数据，`pageSize=10`；k6 5 VU × 15s × 3 轮；只测 `GET /user/order/historyOrders`。

**没做的**：变量 B（给 `orders.user_id` / `order_time`、`order_detail.order_id` 加索引）没做；缓存没加；分页逻辑（`LIMIT offset, size`）没改；`count(*)` 仍然每页全表扫。

## 3. 改了什么

### 3.1 一条请求的 SQL 账单

| 环节 | 基线（官方原样） | 变量 A | 说明 |
| --- | --- | --- | --- |
| 订单总数 | `SELECT count(*) FROM orders WHERE user_id = ?`<br>11.7 ms · 扫 100,000 行 | 未改<br>14.2 ms · 扫 100,000 行 | 仍是全表扫描 |
| 当前页订单 | `SELECT * FROM orders WHERE user_id = ? ORDER BY order_time DESC LIMIT ?, ?`<br>47.8 ms · 扫 100,010 行 | 未改<br>54.3 ms · 扫 100,010 行 | 仍是全表扫描 + 排序 |
| 每单明细 | 循环 **10 次** `SELECT * FROM order_detail WHERE order_id = ?`<br>58–67 ms/次 · 各扫 300,000 行 | **1 次** `SELECT * FROM order_detail WHERE order_id IN (1..10) ORDER BY id`<br>72.4 ms · 扫 300,000 行 · 返回 30 行 | **唯一改动**：查询次数 10 → 1 |
| **合计** | **12 条 SQL** · DB 约 **662 ms** | **3 条 SQL（-75%）** · DB 约 **150–156 ms** | 明细由约 603 ms 降到约 72 ms |

> 单项耗时与扫描行数来自单次采样（performance_schema / `EXPLAIN ANALYZE`）；合计为 report 中的记录口径。

### 3.2 代码只动两个文件

完整 diff：`runs/20261204-2250-a-history/history-code.diff`

1. `OrderDetailMapper`：新增按 `order_id` 集合批量查明细的方法；
2. `OrderServiceImpl`：先判断 `orderIds.isEmpty()`，空页直接返回（避免拼出 `IN ()` 语法错）；再一次性批量查明细，按 `order_id` 分组回填。

### 3.3 正确性核对

都留了响应样本：

1. `page=1`：订单 id 列表与每单明细 id 与基线逐项一致；
2. `page=2`：`200`，10 单，每单 3 条明细；
3. `page=11`：`200`，`records=[]`（越界页不报错，靠 `orderIds.isEmpty()` 保护）。

## 4. 数据与环境

| 项目 | 设置 |
| --- | --- |
| 机器 | WSL 28 vCPU / 15 GiB |
| 运行时 | Corretto 8 `1.8.0_504`；MySQL 8.4.13；Redis 8.10.1（未参与本接口） |
| 数据 | 脚本生成的合成数据（`random.seed(42)`）：`orders` 100,000、`order_detail` 300,000、`user` 1,000、`address_book` 1,000、`shopping_cart` 0；只写独立库 `sky_take_out_bench`，不碰课程原库 `sky_take_out` |
| 测试用户 | `userId=100001`，恰好 100 单（order id 1..100），每单 3 条明细；`pageSize` 固定 10 |
| 索引 | 两张表都只有 `PRIMARY(id)`；`orders.user_id` / `order_time`、`order_detail.order_id` 都没有索引 |
| 端口 | 基线 18080；变量 A 18081 |
| 压测 | k6 5 VU × 15s × 3 轮取中位数；`GET /user/order/historyOrders?page=1&pageSize=10` |
| 认证 | token 由脚本生成（课程默认 JWT secret `itheima`，请求头 `authentication`） |

## 5. 怎么复现

> **能直接用的**：`bench/history-orders.js`（k6 脚本）和 `runs/` 里的证据。  
> **还差一步**：实际执行脚本当时放在工作副本的 `logs/` 里，没有随仓库提交（写死了本机绝对路径、MySQL 密码和真 token）；严格复现前需要把它们搬进 `scripts/` 并去掉写死的路径与密码。

未提交的执行脚本，按阶段列在这里：

| 阶段 | 当时的脚本（未提交） | 作用 |
| --- | --- | --- |
| 数据与认证 | `seed-orders.py`、`make-token.py` | 造合成数据到 `sky_take_out_bench`（口径见第 4 节）；生成测试用户 JWT |
| 启动副本 | `copy-optimized.sh`、`start-baseline.sh`、`run-app-foreground.sh` | 把基线复制成变量 A 工作副本；启动基线 / 变量 A 应用（18080 / 18081） |
| 采集取证 | `capture-sql.sh`、`collect-baseline.sh`、`measure-one.sh`、`call-history.sh`、`explain-history.sh` | 开 general log 统计 SQL 条数与 `Com_select` 增量；单次请求计时；抓响应样本做正确性对比；对三条 SQL 跑 `EXPLAIN ANALYZE` |
| 压测 | `run-baseline-k6.sh` | 调 `bench/history-orders.js` 跑 5 VU × 15s × 3 轮 |

复现步骤：

1. 从课程包 day12 复制官方完整版到 `source/sky-take-out-baseline`，改端口 18080、库 `sky_take_out_bench`；
2. 造数（`seed-orders.py`），生成 token（`make-token.py`）；
3. 启动基线，采集 general log 计数、单次计时、EXPLAIN、k6 三轮；
4. 应用 `runs/20261204-2250-a-history/history-code.diff`（或复制一份改端口 18081），重跑同一套采集；
5. 对比 `page=1` / `page=2` / `page=11` 的响应样本。

> `scripts/README.md` 和 `sql/README.md` 里列的是**计划**脚本名，所以本仓库 `scripts/`、`sql/` 目前只有 README，没有可执行脚本，也没有落地的 `.sql` 文件。

## 6. 证据在哪

| 想看什么 | 打开哪里 |
| --- | --- |
| 结论与完整测量条件 | `runs/20261204-1327-baseline-history/report.md`（基线）、`runs/20261204-2250-a-history/report.md`（变量 A 正式轮） |
| `EXPLAIN ANALYZE` 原文 | `runs/*/history-explain.txt` |
| general log 统计的 SQL 条数 | `runs/*/history-general.tsv` |
| 逐条 SQL 的耗时 / 扫描行数 | `runs/20261204-1327-baseline-history/history-performance.tsv`、`runs/20261204-2250-a-history/history-query-times.tsv` |
| k6 三轮原始结果 | `runs/*/history-k6-{1,2,3}.json` / `.log` |
| 代码改动 | `runs/20261204-2250-a-history/history-code.diff` |
| 响应样本（合成数据） | `runs/*/history-response-*.json`（订单 id 1..100） |

变量 A 第一轮 `runs/20261204-2247-a-history/` 只留了 `history-general.tsv`、k6 三轮与单次响应，缺 `report.md`；正式对比以 `20261204-2250-a-history/` 为准。

## 7. 已知限制 / 没做的

1. 单机 WSL、合成数据、只测一个用户（100 单）、只测一个接口、只有 5 VU；不代表线上容量。
2. p95 220 ms 仍高于 DB 侧的约 150–156 ms，差值来自应用层开销（Tomcat、JSON 序列化、连接池）与 k6 和应用同机抢 CPU，没有单独拆。
3. `IN` 查询仍然扫 300,000 行，`count(*)` 每页都全表扫——真正的量级改善要靠变量 B 的索引，没做。
4. 变量 A 和变量 B 不能同一轮做（否则无法归因），所以现在只有 A 的数字。
5. 没有并发用户、没有混合负载、没有长稳；`bench/README.md` 里提到的 50 RPS × 60s 没有执行。
6. `runs/20261204-2247-a-history/` 缺 `report.md`（当时只留了 general.tsv、k6 三轮和单次响应）。
7. 执行脚本没随仓库提交（见第 5 节），复现需要先搬运和脱敏。

## 8. 仓库边界：公开了什么、没公开什么

**公开（本仓库）**：实验文档、`bench/history-orders.js`、`runs/` 下的报告/执行计划/原始 k6 结果/响应样本/代码 diff；`scripts/` 与 `sql/` 目前只有说明文档。

**未公开（保留在本地私有工作副本与备份）**：`source/`（课程官方完整版源码基线与变量 A 副本）、`logs/`（应用日志、采样 tsv，以及写死本机绝对路径 / MySQL 密码 / 真 token 的执行脚本）、`config/`（含 MySQL 密码）、原 `AGENTS.md`。

**清洗说明**：

1. 原 README 的结论、数字和边界并入本文件；`doc/`、`bench/`、`sql/`、`scripts/`、`runs/` 保持原样。
2. `runs/20261204-2250-a-history/history-code.diff` 头部的旧绝对路径改成相对路径 `source/sky-take-out-baseline/...` / `source/sky-take-out-optimized/...`。
3. `doc/慢查询候选.md` 里指向另一个仓库（`hm-dianping` 静态检查）的链接改成纯文本说明。
4. runs 里的响应样本是合成数据，不含真实用户信息；JWT secret 用的是课程默认值 `itheima`，仅出现在报告正文里，不是真实凭据。
