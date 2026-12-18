<template>
  <router-view />
</template>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body, #app {
  height: 100%;
  font-family: 'Helvetica Neue', Helvetica, 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', Arial, sans-serif;
}
</style>

<style>
:root {
  --line: #e5ebf4;
  --el-color-primary: #2862e8;
  --el-color-primary-light-3: #5483ed;
  --el-color-primary-light-5: #89aafa;
  --el-color-primary-light-7: #bed2ff;
  --el-color-primary-light-8: #d9e6ff;
  --el-color-primary-light-9: #eff5ff;
  --el-color-primary-dark-2: #204fc2;
  --el-border-radius-base: 8px;
  --el-border-color: #d9e1ee;
  --el-text-color-primary: #192841;
  --el-text-color-regular: #465873;
  --el-text-color-secondary: #6b7f98;
}
#app .el-card {
  --el-card-border-radius: 14px;
  --el-card-border-color: var(--line);
  --el-card-padding: 22px;
  box-shadow: 0 2px 6px #243b6004;
}
.main .el-card__header {font-size:16px;color:#192841}
.main .el-table {
  --el-table-header-bg-color:#f5f8fc;
  --el-table-header-text-color:#5e718b;
  --el-table-border-color:#edf1f7;
  --el-table-row-hover-bg-color:#f5f9ff;
  font-variant-numeric:tabular-nums;
}
.main .el-table th.el-table__cell {font-size:13px;font-weight:500;padding-block:10px}
.main .el-table td.el-table__cell {padding-block:12px}
.main .el-table th:first-child {border-radius:7px 0 0 7px}
.main .el-table th:last-child {border-radius:0 7px 7px 0}
.main .el-pagination {overflow-x:auto;min-height:40px}
.main .el-input__wrapper,.main .el-select__wrapper {min-height:36px}
.main .el-input--large .el-input__wrapper {min-height:44px}
.main .el-button--default,.main .el-button--primary:not(.is-link) {font-weight:500}
.main .el-card__header .card-title {font-size:16px}
.el-dialog {--el-dialog-border-radius:14px;max-width:calc(100vw - 24px)}
@media(max-width:700px) {
  #app .el-card {--el-card-padding:14px}
  .main .el-pagination {justify-content:flex-start!important}
  .main .el-form--inline .el-form-item {margin:0 8px 12px 0;max-width:100%}
  .main .el-form-item__content {min-width:0}
  .main .el-card__header>div {flex-wrap:wrap;gap:10px}
}
</style>
