import pg from 'pg';

export type RunFindByIdParams = {
	id: string;
}

export type RunFindByIdResult = {
	id: string;
	website_id: string;
	trigger: ('manual' | 'api' | 'schedule' | 'webhook');
	target_url: string;
	commit_sha: string | null;
	status: ('queued' | 'running' | 'completed' | 'failed' | 'cancelled');
	total_flows: number;
	passed: number;
	failed: number;
	errored: number;
	new_baselines: number;
	created_by: string | null;
	queued_at: Date;
	started_at: Date | null;
	finished_at: Date | null;
	error: string | null;
}

export async function runFindById(client: pg.Client | pg.Pool | pg.PoolClient, params: RunFindByIdParams): Promise<RunFindByIdResult | null> {
	const sql = `
	SELECT id, website_id, trigger, target_url, commit_sha, status,
	       total_flows, passed, failed, errored, new_baselines,
	       created_by, queued_at, started_at, finished_at, error
	FROM test_runs WHERE id = $1
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => res.rows.length > 0 ? mapArrayToRunFindByIdResult(res.rows[0]) : null);
}

function mapArrayToRunFindByIdResult(data: any) {
	const result: RunFindByIdResult = {
		id: data[0],
		website_id: data[1],
		trigger: data[2],
		target_url: data[3],
		commit_sha: data[4],
		status: data[5],
		total_flows: data[6],
		passed: data[7],
		failed: data[8],
		errored: data[9],
		new_baselines: data[10],
		created_by: data[11],
		queued_at: new Date(data[12]),
		started_at: data[13] != null ? new Date(data[13]) : data[13],
		finished_at: data[14] != null ? new Date(data[14]) : data[14],
		error: data[15]
	}
	return result;
}