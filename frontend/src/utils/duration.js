export function formatDuration(seconds) {
  if (seconds == null) return '-'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return (hours ? hours + '小时' : '') + minutes + '分' + (seconds % 60) + '秒'
}
