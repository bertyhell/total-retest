import pg from 'pg';

export type ResultInsertParams = {
	runId: string;
	flowId: string;
	status: string;
	stepCount: number;
	failedSteps: number;
	maxDiffRatio: number | null;
	durationMs: number | null;
	error: string | null;
	stepOutcomes: any;
	networkMisses: any;
}

export type ResultInsertResult = {
	id: string;
	run_id: string;
	flow_id: string;
	status: ('passed' | 'failed' | 'error' | 'approved' | 'new_baseline');
}

export async function resultInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: ResultInsertParams): Promise<ResultInsertResult> {
	const sql = `
	INSERT INTO test_results (run_id, flow_id, status, step_count, failed_steps,
	                          max_diff_ratio, duration_ms, error, step_outcomes, network_misses)
	VALUES ($1, $2, $3, $4, $5,
	        $6, $7, $8, $9, $10)
	ON CONFLICT (run_id, flow_id) DO UPDATE SET
	  status = EXCLUDED.status, step_count = EXCLUDED.step_count,
	  failed_steps = EXCLUDED.failed_steps, max_diff_ratio = EXCLUDED.max_diff_ratio,
	  duration_ms = EXCLUDED.duration_ms, error = EXCLUDED.error,
	  step_outcomes = EXCLUDED.step_outcomes, network_misses = EXCLUDED.network_misses
	RETURNING id, run_id, flow_id, status
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.runId, params.flowId, params.status, params.stepCount, params.failedSteps, params.maxDiffRatio, params.durationMs, params.error, params.stepOutcomes, params.networkMisses] })
		.then(res => mapArrayToResultInsertResult(res.rows[0]));
}

function mapArrayToResultInsertResult(data: any) {
	const result: ResultInsertResult = {
		id: data[0],
		run_id: data[1],
		flow_id: data[2],
		status: data[3]
	}
	return result;
}