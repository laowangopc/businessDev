---
name: private-bank-briefing
title: "私行客户管户简报导出"
category: report
domainId: retail_crm_dw
templateSource: "bank-assets/retail_crm/private-bank-briefing"
profile: production
version: "2.1.0"
sharedScripts: [ontology_client.py, pdf_export.py]
---

# 私行客户管户简报导出

生成脱敏版私行管户一页纸简报，支持 PDF/Word 归档。

## 生产红线约束
- 数据分级：L3（脱敏字段：idNo, mobile, accountNo）
- 依赖宽表：dws_retail_cust_aum_daily, dws_retail_touchpoint_30d
- 禁止写入只读保护域：ipc_mfg_dd, 客户身份主档, 账户核心台账, 营销联系授权
