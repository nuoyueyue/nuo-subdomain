/** 模拟 DNS（未配置凭证或 MOCK_DNS=true 时使用）：只写本地 SQLite（db.mockRecords），不访问外部接口 */
import { db, save, uid } from '../store.js';
import { inScopeLabel } from './common.js';

function zones() {
  if (!db.mockRecords) db.mockRecords = {};
  return db.mockRecords;
}

export async function listDomains() {
  return (db.settings.zones || []).map((z) => ({
    name: String(z.domain || '').toLowerCase(),
    unicodeName: z.domain || '',
    lifecycleStatus: 'registered',
    expirationDate: new Date(Date.now() + 200 * 864e5).toISOString(),
    nameservers: { provider: 'basic', hosts: ['ns1.example.net', 'ns2.example.net'] },
  }));
}

export async function probe() {
  return { total: (db.settings.zones || []).length, warnings: [] };
}

export async function getRecords(zone) {
  return (zones()[zone] || []).map((r) => ({ ...r }));
}

export async function replaceSubdomainRecords(zone, label, desired) {
  const map = zones();
  const list = map[zone] || (map[zone] = []);
  const kept = list.filter((r) => !inScopeLabel(label, r.name));
  map[zone] = [...kept, ...desired.map((r) => ({ id: uid('mock_'), ...r }))];
  save();
  return null;
}

export async function deleteSubdomainRecords(zone, label) {
  const map = zones();
  const list = map[zone] || [];
  map[zone] = list.filter((r) => !inScopeLabel(label, r.name));
  save();
  return null;
}
