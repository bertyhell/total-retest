import pg from 'pg';

export type ResultFindByIdParams = {
	id: string;
}

export type ResultFindByIdResult = {
	id: string;
	run_id: string;
	flow_id: string;
	status: string;
	step_count: number;
	failed_steps: number;
	max_diff_ratio: number | null;
	duration_ms: number | null;
	error: string | null;
	step_outcomes: any;
	network_misses: any;
	reviewed_by: string | null;
	reviewed_at: Date | null;
	review_note: string | null;
	created_at: Date;
	flow_name: string;
	website_id: string;
	flow_status: string;
	target_url: string;
	commit_sha: string | null;
}

export async function resultFindById(client: pg.Client | pg.Pool | pg.PoolClient, params: ResultFindByIdParams): Promise<ResultFindByIdResult[]> {
	const sql = `
	SELECT r.id, r.run_id, r.flow_id, r.status, r.step_count, r.failed_steps,
	       r.max_diff_ratio, r.duration_ms, r.error, r.step_outcomes, r.network_misses,
	       r.reviewed_by, r.reviewed_at, r.review_note, r.created_at,
	       f.name AS flow_name, f.website_id, f.status AS flow_status,
	       t.target_url, t.commit_sha
	FROM test_results r
	JOIN flows f ON f.id = r.flow_id
	JOIN test_runs t ON t.id = r.run_id
	WHERE r.id = $1
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => res.rows.map(row => mapArrayToResultFindByIdResult(row)));
}

function mapArrayToResultFindByIdResult(data: any) {
	const result: ResultFindByIdResult = {
		id: data[0],
		run_id: data[1],
		flow_id: data[2],
		status: data[3],
		step_count: data[4],
		failed_steps: data[5],
		max_diff_ratio: data[6],
		duration_ms: data[7],
		error: data[8],
		step_outcomes: data[9],
		network_misses: data[10],
		reviewed_by: data[11],
		reviewed_at: data[12] != null ? new Date(data[12]) : data[12],
		review_note: data[13],
		created_at: new Date(data[14]),
		flow_name: data[15],
		website_id: data[16],
		flow_status: data[17],
		target_url: data[18],
		commit_sha: data[19]
	}
	return result;
}