import pg from 'pg';

export type RunFinishData = {
	status: ('queued' | 'running' | 'completed' | 'failed' | 'cancelled');
	error: string | null;
	passed: number;
	failed: number;
	errored: number;
	newBaselines: number;
}

export type RunFinishParams = {
	id: string;
}

export type RunFinishResult = {
	id: string;
	website_id: string;
	status: ('queued' | 'running' | 'completed' | 'failed' | 'cancelled');
	passed: number;
	failed: number;
	errored: number;
	new_baselines: number;
}

export async function runFinish(client: pg.Client | pg.Pool | pg.PoolClient, data: RunFinishData, params: RunFinishParams): Promise<RunFinishResult> {
	const sql = `
	UPDATE test_runs
	SET status = $1, finished_at = now(), error = $2,
	    passed = $3, failed = $4, errored = $5, new_baselines = $6
	WHERE id = $7
	RETURNING id, website_id, status, passed, failed, errored, new_baselines
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.status, data.error, data.passed, data.failed, data.errored, data.newBaselines, params.id] })
		.then(res => mapArrayToRunFinishResult(res.rows[0]));
}

function mapArrayToRunFinishResult(data: any) {
	const result: RunFinishResult = {
		id: data[0],
		website_id: data[1],
		status: data[2],
		passed: data[3],
		failed: data[4],
		errored: data[5],
		new_baselines: data[6]
	}
	return result;
}