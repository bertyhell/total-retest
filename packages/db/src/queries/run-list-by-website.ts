import pg from 'pg';

export type RunListByWebsiteParams = {
	websiteId: string;
}

export type RunListByWebsiteResult = {
	id: string;
	trigger: ('manual' | 'api' | 'schedule' | 'webhook');
	target_url: string;
	commit_sha: string | null;
	status: ('queued' | 'running' | 'completed' | 'failed' | 'cancelled');
	total_flows: number;
	passed: number;
	failed: number;
	errored: number;
	new_baselines: number;
	queued_at: Date;
	started_at: Date | null;
	finished_at: Date | null;
}

export async function runListByWebsite(client: pg.Client | pg.Pool | pg.PoolClient, params: RunListByWebsiteParams): Promise<RunListByWebsiteResult[]> {
	const sql = `
	SELECT id, trigger, target_url, commit_sha, status,
	       total_flows, passed, failed, errored, new_baselines,
	       queued_at, started_at, finished_at
	FROM test_runs WHERE website_id = $1 ORDER BY queued_at DESC
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId] })
		.then(res => res.rows.map(row => mapArrayToRunListByWebsiteResult(row)));
}

function mapArrayToRunListByWebsiteResult(data: any) {
	const result: RunListByWebsiteResult = {
		id: data[0],
		trigger: data[1],
		target_url: data[2],
		commit_sha: data[3],
		status: data[4],
		total_flows: data[5],
		passed: data[6],
		failed: data[7],
		errored: data[8],
		new_baselines: data[9],
		queued_at: new Date(data[10]),
		started_at: data[11] != null ? new Date(data[11]) : data[11],
		finished_at: data[12] != null ? new Date(data[12]) : data[12]
	}
	return result;
}