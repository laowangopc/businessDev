---
name: followup-plan
title: "合规跟进计划生成"
category: planning
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/followup-plan"
profile: production
version: "2.1.0"
sharedScripts: [ontology_client.py, redline_policy.py]
---

# 合规跟进计划生成

结合客户联系授权与持仓到期日生成客户经理外呼与面访行动清单。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
