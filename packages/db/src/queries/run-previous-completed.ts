import pg from 'pg';

export type RunPreviousCompletedParams = {
	websiteId: string;
	excludeRunId: string;
}

export type RunPreviousCompletedResult = {
	id: string;
	status: ('queued' | 'running' | 'completed' | 'failed' | 'cancelled');
	failed: number;
	errored: number;
	finished_at: Date | null;
}

export async function runPreviousCompleted(client: pg.Client | pg.Pool | pg.PoolClient, params: RunPreviousCompletedParams): Promise<RunPreviousCompletedResult[]> {
	const sql = `
	SELECT id, status, failed, errored, finished_at
	FROM test_runs
	WHERE website_id = $1 AND status = 'completed' AND id <> $2
	ORDER BY finished_at DESC
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId, params.excludeRunId] })
		.then(res => res.rows.map(row => mapArrayToRunPreviousCompletedResult(row)));
}

function mapArrayToRunPreviousCompletedResult(data: any) {
	const result: RunPreviousCompletedResult = {
		id: data[0],
		status: data[1],
		failed: data[2],
		errored: data[3],
		finished_at: data[4] != null ? new Date(data[4]) : data[4]
	}
	return result;
}