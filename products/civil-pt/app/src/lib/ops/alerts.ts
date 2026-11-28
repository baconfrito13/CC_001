/**
 * When the operator is told something is wrong (docs/04-architecture.md section 12). Pure: the
 * numbers come in, the alerts come out, so every threshold is tested without a database.
 *
 *   failure_rate   more than 3 % of the sheets that finished in the last 24 hours failed (with at
 *                  least 20 of them: one failure among five sheets is not a trend);
 *   stuck_sheets   this run of the maintenance had to fail sheets stuck in `processing`: an
 *                  executor died before it finished;
 *   queue_stalled  a sheet has been waiting in the queue for more than 10 minutes: nobody is
 *                  taking them (the cron runs every minute and starts the executor).
 */

export const ALERT_THRESHOLDS = {
  /** Failed sheets over finished sheets, in the last 24 hours. */
  failureShare: 0.03,
  /** Fewer finished sheets than this and the share says nothing. */
  minFinished: 20,
  queueStallSeconds: 600,
} as const;

export type AlertKind = "failure_rate" | "stuck_sheets" | "queue_stalled";

export interface AlertInput {
  finished: number;
  failed: number;
  /** Sheets the maintenance run failed because they were stuck. */
  sweptThisRun: number;
  /** How long the oldest queued sheet has waited, or null when the queue is empty. */
  oldestQueuedSeconds: number | null;
}

export interface Alert {
  kind: AlertKind;
  /** Numbers only: an alert never carries a name, an email or a sheet. */
  figures: Record<string, number>;
}

export function evaluateAlerts(input: AlertInput): Alert[] {
  const alerts: Alert[] = [];
  const { failureShare, minFinished, queueStallSeconds } = ALERT_THRESHOLDS;
  if (input.finished >= minFinished && input.failed / input.finished > failureShare) {
    alerts.push({
      kind: "failure_rate",
      figures: {
        failed: input.failed,
        finished: input.finished,
        percent: Math.round((input.failed / input.finished) * 1000) / 10,
      },
    });
  }
  if (input.sweptThisRun > 0) {
    alerts.push({ kind: "stuck_sheets", figures: { swept: input.sweptThisRun } });
  }
  if (
    input.oldestQueuedSeconds !== null &&
    input.oldestQueuedSeconds > queueStallSeconds
  ) {
    alerts.push({
      kind: "queue_stalled",
      figures: { waitingMinutes: Math.floor(input.oldestQueuedSeconds / 60) },
    });
  }
  return alerts;
}

/** The email the operator reads (pt-PT: it is the founder's inbox). Figures only. */
export function alertEmail(alert: Alert): { subject: string; text: string } {
  const f = alert.figures;
  switch (alert.kind) {
    case "failure_rate":
      return {
        subject: "[Rastoplan] Alerta: muitas folhas a falhar",
        text: `${f.failed} de ${f.finished} folhas falharam nas últimas 24 horas (${f.percent} %; o limite é 3 %).\n\nVer o runbook «Fila presa e folhas a falhar» em docs/runbooks e os registos da Vercel (procurar sheet_processing_failed).`,
      };
    case "stuck_sheets":
      return {
        subject: "[Rastoplan] Alerta: folhas presas em processamento",
        text: `A manutenção falhou ${f.swept} folha(s) que estavam a processar há mais de 5 minutos e devolveu-as ao saldo do cliente. Um executor terminou antes de acabar.\n\nVer o runbook «Fila presa e folhas a falhar» em docs/runbooks.`,
      };
    case "queue_stalled":
      return {
        subject: "[Rastoplan] Alerta: a fila de processamento parou",
        text: `Há folhas à espera há ${f.waitingMinutes} minutos. O cron da manutenção devia ter arrancado o executor a cada minuto.\n\nConfirmar que o cron corre (Vercel, plano Pro) e ver o runbook «Fila presa e folhas a falhar» em docs/runbooks.`,
      };
  }
}
