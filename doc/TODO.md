# TODO

## 阶段 0：基线

- [x] 复制官方代码到 `source/sky-take-out-baseline`
- [x] 构建官方 baseline（`mvn -DskipTests package` 通过）
- [x] 建独立库 `sky_take_out_bench`
- [x] 配置 baseline 指向独立库（`config/application-dev.yml`）
- [x] 参考手搓版适配 IDEA 项目配置（Maven 根/数据源/VCS/JDK/运行配置）

## 阶段 1：数据与认证

- [x] 用 `logs/seed-orders.py` 造 100k orders / 300k order_detail / 1k users
- [x] 核对行数、索引和测试用户 100001 的 100 单
- [x] 准备测试用户 token
- [x] `GET /user/order/historyOrders` 返回正确分页

## 阶段 2：baseline 测量

- [x] 单请求 general log：确认 12 条 SQL
- [x] `EXPLAIN ANALYZE`：count / 分页 / 明细查询
- [x] k6 5 VU×15s×3，记录 p95/p99/成功数
- [x] 采样 `Com_select`/DB CPU
- [x] 结果写入 `runs/20261204-1327-baseline-history/`

## 阶段 3：优化

- [x] 复制 baseline 到 `source/sky-take-out-optimized`
- [x] optimized 的 IDEA 运行配置改为端口 18081，源码与 baseline 一致
- [x] 只做“批量查明细”一个变量
- [x] 复测 SQL 条数、p95、扫描行数
- [ ] 再单独做索引变量（如需要）
- [x] 结果写入 `runs/20261204-2250-a-history/`

## 阶段 4：收尾

- [x] 对比报告（before/after/边界）
- [x] 检查页面内容一致
- [x] 确认未触碰 `sky_take_out`、official 原目录
- [ ] 提交文档/脚本/小结果（不提交 source/logs/raw）
