# ParkCar 停车管理系统

Vue 3 + Element Plus 前端，Fastify 5 + TypeScript 后端，SQLite 单文件数据库。支持车位分配、进出场、计费结算、月卡、黑名单、操作日志和营收报表。收款方式只做账务登记，未接入微信或支付宝支付网关。

**从旧版本升级时，先看[数据迁移](docs/05-开发计划与部署方案.md#从-mysql-迁移)**。首次启动会创建新库，导入程序拒绝覆盖已有文件。旧版登录令牌失效，请重新登录。

## Windows 一键调试

安装 Node.js 22.13 以上版本（建议 22.x 最新补丁版，含 npm）。首次使用在根目录运行 `npm --prefix backend ci` 和 `npm --prefix frontend ci`。双击 [runDev.bat](runDev.bat)，在两个终端分别运行前后端的 `npm run dev`。启动后访问 [本地工作台](http://localhost:5173)。无需 Java、Maven、Docker 或独立数据库服务。

| PowerShell 命令 | 用途 |
| --- | --- |
| `.\runDev.bat` | 启动前后端，在各自窗口按 Ctrl+C 停止 |
| `npm --prefix backend run typecheck` | 严格检查后端、测试和工具脚本的类型 |
| `npm --prefix backend run build` | 将后端编译到 `backend/dist` 并复制建表脚本 |
| `npm --prefix backend test` | 运行隔离测试，不写业务库 |

新库初始化 3 个停车场、60 个车位、2 条规则、3 个套餐。管理员默认 `admin / 123456`，可在首次启动前设置 `ADMIN_PASSWORD`。已有账号的密码通过用户管理修改。导入库使用原账号密码。

## Docker Compose

先停止本地调试。项目根目录执行以下命令。

```sh
docker compose up -d --build --wait
docker compose ps
docker compose logs -f backend
```

访问 [Docker 工作台](http://localhost)，停止用 `docker compose stop`。前端 Nginx 监听 80，后端 8080，主机端口默认只绑定回环地址。镜像只包含代码和依赖，运行数据来自宿主机 `backend/data`。Linux 首次运行前需保证此目录对容器内 node 用户可写。

## 数据与服务

- 本地和 Compose 默认共用 `backend/data/parkcar.sqlite`，**两种方式择一运行**。不要同时在 Windows 和 Linux 容器中打开同一 SQLite 文件。
- 本地 API 为 `http://127.0.0.1:8080/api`，健康检查为 [GET /health](http://127.0.0.1:8080/health)。Vite 和 Nginx 都转发 `/api`。
- 查看 `ParkCar backend` 和 `ParkCar frontend` 两个终端的实时日志。Node 22 可能打印 SQLite 或 TypeScript 类型擦除的实验性提示。
- 使用单进程和本地磁盘。备份前停止服务并复制完整数据目录。切勿将运行库、备份或密码提交到 Git。

## 文档

1. [需求、角色和范围](docs/01-项目概述与需求分析.md)
2. [架构与业务流程](docs/02-系统架构与功能设计.md)
3. [SQLite 表、约束和计费](docs/03-数据库设计.md)
4. [API 请求与响应](docs/04-接口设计.md)
5. [开发、部署、MySQL 导入与回退](docs/05-开发计划与部署方案.md)
