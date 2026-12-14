---
name: wealth-suitability
title: "理财适当性双录核验"
category: validation
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/wealth-suitability"
profile: production
version: "2.1.0"
sharedScripts: [redline_policy.py, pii_masker.py]
---

# 理财适当性双录核验

校验客户风险承受能力评级与拟推荐产品风险等级匹配度，严禁越级推介。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
