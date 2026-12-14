---
name: churn-warning
title: "高价值客户流失预警"
category: risk
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/churn-warning"
profile: production
version: "2.1.0"
sharedScripts: [ontology_client.py, redline_policy.py]
---

# 高价值客户流失预警

识别资金大额转出、定期到期未续作与低互动组合流失风险。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
