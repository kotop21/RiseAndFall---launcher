const activeBackgroundOperations = new Set<string>();
let wakeCallback: (() => void) | null = null;

export function setBackgroundActivityWakeCallback(cb: (() => void) | null): void {
  wakeCallback = cb;
}

export function setBackgroundActivity(operationId: string, isActive: boolean): void {
  if (isActive) {
    activeBackgroundOperations.add(operationId);
  } else {
    activeBackgroundOperations.delete(operationId);
  }
  wakeCallback?.();
}

export function isBackgroundActivityActive(): boolean {
  return activeBackgroundOperations.size > 0;
}
