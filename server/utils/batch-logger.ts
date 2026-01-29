export interface LogEntry {
  time: string;
  message: string;
}

const MAX_LOGS = 1000;
const logs: LogEntry[] = [];

export function addLog(message: string) {
  const time = new Date().toLocaleTimeString();
  logs.push({ time, message });
  if (logs.length > MAX_LOGS) {
    logs.shift();
  }
}

export function getLogs() {
  return logs;
}

export function clearLogs() {
  logs.length = 0;
}
