/* API 入口：只负责挂载中间件与各路由模块，具体接口按领域拆分在 routes/ 下 */
import { createRouter } from './http.js';
import { attachUser } from './auth.js';
import { registerPublicRoutes } from './routes/public.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerUserRoutes } from './routes/user.js';
import { registerAdminRoutes, describeSettingsChanges } from './routes/admin.js';
import { gateUserWrite } from './routes/shared.js';

export const api = createRouter();

api.use(attachUser);

registerPublicRoutes(api);
registerAuthRoutes(api);
registerUserRoutes(api);
registerAdminRoutes(api);

// 兼容既有导入路径（测试与内部调用从 api.js 取这两个工具函数）
export { gateUserWrite, describeSettingsChanges };
