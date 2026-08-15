import pg from 'pg';

export type ResultListFailingParams = {
	runId: string;
}

export type ResultListFailingResult = {
	id: string;
	flow_id: string;
	status: string;
	failed_steps: number;
	flow_name: string;
}

export async function resultListFailing(client: pg.Client | pg.Pool | pg.PoolClient, params: ResultListFailingParams): Promise<ResultListFailingResult[]> {
	const sql = `
	SELECT r.id, r.flow_id, r.status, r.failed_steps, f.name AS flow_name
	FROM test_results r JOIN flows f ON f.id = r.flow_id
	WHERE r.run_id = $1 AND r.status IN ('failed', 'error')
	ORDER BY f.name
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.runId] })
		.then(res => res.rows.map(row => mapArrayToResultListFailingResult(row)));
}

function mapArrayToResultListFailingResult(data: any) {
	const result: ResultListFailingResult = {
		id: data[0],
		flow_id: data[1],
		status: data[2],
		failed_steps: data[3],
		flow_name: data[4]
	}
	return result;
}