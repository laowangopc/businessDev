---
name: aum-attribution
title: "AUM 波动归因分析"
category: analysis
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/aum-attribution"
profile: production
version: "2.1.0"
sharedScripts: [ontology_client.py]
---

# AUM 波动归因分析

拆解存款、理财、基金与质押变动对单客及支行 AUM 增减的贡献度。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
