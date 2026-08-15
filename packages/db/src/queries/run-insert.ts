import pg from 'pg';

export type RunInsertParams = {
	websiteId: string;
	trigger: string;
	targetUrl: string;
	commitSha: string | null;
	totalFlows: number;
	createdBy: string | null;
}

export type RunInsertResult = {
	id: string;
	website_id: string;
	trigger: ('manual' | 'api' | 'schedule' | 'webhook');
	target_url: string;
	commit_sha: string | null;
	status: ('queued' | 'running' | 'completed' | 'failed' | 'cancelled');
	total_flows: number;
	queued_at: Date;
}

export async function runInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: RunInsertParams): Promise<RunInsertResult> {
	const sql = `
	INSERT INTO test_runs (website_id, trigger, target_url, commit_sha, total_flows, created_by)
	VALUES ($1, $2, $3, $4, $5, $6)
	RETURNING id, website_id, trigger, target_url, commit_sha, status, total_flows, queued_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId, params.trigger, params.targetUrl, params.commitSha, params.totalFlows, params.createdBy] })
		.then(res => mapArrayToRunInsertResult(res.rows[0]));
}

function mapArrayToRunInsertResult(data: any) {
	const result: RunInsertResult = {
		id: data[0],
		website_id: data[1],
		trigger: data[2],
		target_url: data[3],
		commit_sha: data[4],
		status: data[5],
		total_flows: data[6],
		queued_at: new Date(data[7])
	}
	return result;
}