# runs

每次实验一个时间戳目录，不覆盖旧结果。

## 命名

```text
runs/20261204-history-nplus1/
├── baseline/
│   ├── meta.txt
│   ├── summary.json
│   ├── raw.json          # gitignore
│   ├── sql-count.txt
│   ├── explain.txt
│   └── sample.csv
├── optimized/
│   └── ...
└── report.md
```

## report.md 模板

```text
实验：用户订单历史 N+1
环境：<JDK / MySQL / 连接池 / 机器>
数据：orders=<n> order_detail=<n> pageSize=10
方法：<接口 / 5 VU×15s×3 或 50 RPS×60s / general log / EXPLAIN>
结论：<baseline SQL 条数/p95/扫描行数> → <optimized ...>
证据：<当前目录文件清单>
边界：官方代码基线；合成数据；只改了一个变量
```

## 规则

- `raw.json`、大日志、token 不提交。
- 结果与代码版本、数据行数绑定；换数据/换代码要新开 run。
- 不把一次最好值当结论；至少 3 次或明确写“单次”。
