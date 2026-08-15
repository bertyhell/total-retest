import pg from 'pg';

export type BaselineInsertParams = {
	flowId: string;
	stepIndex: number;
	screenshotId: string;
	runId: string | null;
	approvedBy: string | null;
	note: string | null;
}

export type BaselineInsertResult = {
	id: string;
	flow_id: string;
	step_index: number;
	screenshot_id: string;
	approved_at: Date;
}

export async function baselineInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: BaselineInsertParams): Promise<BaselineInsertResult> {
	const sql = `
	INSERT INTO baselines (flow_id, step_index, screenshot_id, run_id, approved_by, note)
	VALUES ($1, $2, $3, $4, $5, $6)
	RETURNING id, flow_id, step_index, screenshot_id, approved_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.flowId, params.stepIndex, params.screenshotId, params.runId, params.approvedBy, params.note] })
		.then(res => mapArrayToBaselineInsertResult(res.rows[0]));
}

function mapArrayToBaselineInsertResult(data: any) {
	const result: BaselineInsertResult = {
		id: data[0],
		flow_id: data[1],
		step_index: data[2],
		screenshot_id: data[3],
		approved_at: new Date(data[4])
	}
	return result;
}