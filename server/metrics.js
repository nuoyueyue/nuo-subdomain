/**
 * 轻量运行指标（供 /healthz 与 /metrics 使用，零依赖）。
 * 只保留最近一段时间的计数（进程内累计），重启归零。
 */
const counters = {
  rate_limit_rejects_total: 0,
  dns_write_failures_total: 0,
  report_flags_total: 0,
};

export function incMetric(name, n = 1) {
  if (Object.prototype.hasOwnProperty.call(counters, name)) counters[name] += n;
}

export function getMetrics() {
  return { ...counters };
}
