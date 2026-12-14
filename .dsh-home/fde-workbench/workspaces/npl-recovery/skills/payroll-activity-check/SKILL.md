---
name: payroll-activity-check
title: "代发薪客群留存监测"
category: analysis
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/payroll-activity-check"
profile: production
version: "2.1.0"
sharedScripts: [ontology_client.py]
---

# 代发薪客群留存监测

跟踪代发入账后资金留存率与理财转化漏斗，识别重点运营企业。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
