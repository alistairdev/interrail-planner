export type RunActionResult = 'ok' | 'locked' | 'error';

export type RunAction = (
  action: (confirm: boolean) => Promise<unknown>,
) => Promise<RunActionResult>;
