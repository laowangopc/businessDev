---
name: product-holding-audit
title: "持仓集中度与到期体检"
category: analysis
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/product-holding-audit"
profile: production
version: "2.1.0"
sharedScripts: [ontology_client.py]
---

# 持仓集中度与到期体检

排查单一产品占比过高与未来 14 天集中到期资产，提示再配置窗口。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
