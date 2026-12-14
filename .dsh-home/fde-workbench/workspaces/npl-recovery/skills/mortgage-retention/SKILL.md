---
name: mortgage-retention
title: "按揭提前还款挽留评估"
category: planning
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/mortgage-retention"
profile: production
version: "2.1.0"
sharedScripts: [ontology_client.py]
---

# 按揭提前还款挽留评估

测算按揭客群综合贡献度与利率敏感度，输出合规挽留策略建议。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
