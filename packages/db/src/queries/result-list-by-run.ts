import pg from 'pg';

export type ResultListByRunParams = {
	runId: string;
}

export type ResultListByRunResult = {
	id: string;
	flow_id: string;
	status: string;
	step_count: number;
	failed_steps: number;
	max_diff_ratio: number | null;
	duration_ms: number | null;
	error: string | null;
	network_misses: any;
	reviewed_by: string | null;
	reviewed_at: Date | null;
	flow_name: string;
	flow_status: string;
}

export async function resultListByRun(client: pg.Client | pg.Pool | pg.PoolClient, params: ResultListByRunParams): Promise<ResultListByRunResult[]> {
	const sql = `
	SELECT r.id, r.flow_id, r.status, r.step_count, r.failed_steps,
	       r.max_diff_ratio, r.duration_ms, r.error, r.network_misses,
	       r.reviewed_by, r.reviewed_at, f.name AS flow_name, f.status AS flow_status
	FROM test_results r JOIN flows f ON f.id = r.flow_id
	WHERE r.run_id = $1 ORDER BY f.name
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.runId] })
		.then(res => res.rows.map(row => mapArrayToResultListByRunResult(row)));
}

function mapArrayToResultListByRunResult(data: any) {
	const result: ResultListByRunResult = {
		id: data[0],
		flow_id: data[1],
		status: data[2],
		step_count: data[3],
		failed_steps: data[4],
		max_diff_ratio: data[5],
		duration_ms: data[6],
		error: data[7],
		network_misses: data[8],
		reviewed_by: data[9],
		reviewed_at: data[10] != null ? new Date(data[10]) : data[10],
		flow_name: data[11],
		flow_status: data[12]
	}
	return result;
}