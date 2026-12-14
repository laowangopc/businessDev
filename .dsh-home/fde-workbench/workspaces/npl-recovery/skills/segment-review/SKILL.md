---
name: segment-review
title: "客群分层与净资产洞察"
category: analysis
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/segment-review"
profile: production
version: "2.1.0"
sharedScripts: [ontology_client.py, pii_masker.py]
---

# 客群分层与净资产洞察

按净 AUM（剔除质押冻结）与近 30 天交易活跃度输出客群分层诊断。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
