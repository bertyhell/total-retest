import pg from 'pg';

export type RunNeedingNotificationParams = {
	lookbackSeconds: number;
}

export type RunNeedingNotificationResult = {
	id: string;
	website_id: string;
	status: string;
	passed: number;
	failed: number;
	errored: number;
	finished_at: Date;
}

export async function runNeedingNotification(client: pg.Client | pg.Pool | pg.PoolClient, params: RunNeedingNotificationParams): Promise<RunNeedingNotificationResult[]> {
	const sql = `
	SELECT r.id, r.website_id, r.status, r.passed, r.failed, r.errored, r.finished_at
	FROM test_runs r
	WHERE r.status IN ('completed', 'failed')
	  AND r.finished_at IS NOT NULL
	  AND r.finished_at > now() - make_interval(secs => $1)
	  AND NOT EXISTS (
	    SELECT 1 FROM notification_deliveries d WHERE d.run_id = r.id
	  )
	ORDER BY r.finished_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.lookbackSeconds] })
		.then(res => res.rows.map(row => mapArrayToRunNeedingNotificationResult(row)));
}

function mapArrayToRunNeedingNotificationResult(data: any) {
	const result: RunNeedingNotificationResult = {
		id: data[0],
		website_id: data[1],
		status: data[2],
		passed: data[3],
		failed: data[4],
		errored: data[5],
		finished_at: new Date(data[6])
	}
	return result;
}