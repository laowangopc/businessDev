---
name: consent-guard
title: "营销免打扰与授权闸门"
category: governance
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/consent-guard"
profile: production
version: "2.1.0"
sharedScripts: [redline_policy.py, pii_masker.py]
---

# 营销免打扰与授权闸门

在任何触达动作前强制校验客户授权状态与静默期红线。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
