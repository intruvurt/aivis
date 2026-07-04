export type Mode = 'engine' | 'simulation' | 'replay';

export class ExecutionGate {
  static mode: Mode = (process.env.EXECUTION_MODE as Mode) || 'engine';

  static assertEngineWrite(source = ''): void {
    if (ExecutionGate.mode !== 'engine') {
      throw new Error(`[VIOLATION] Simulation attempted engine write: ${source}`);
    }
  }

  static allowReadOnly(): boolean {
    return ExecutionGate.mode !== 'blocked';
  }
}

export default ExecutionGate;
