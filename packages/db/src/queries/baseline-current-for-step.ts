import pg from 'pg';

export type BaselineCurrentForStepParams = {
	flowId: string;
	stepIndex: number;
}

export type BaselineCurrentForStepResult = {
	id: string;
	screenshot_id: string;
	path: string;
	sha256: string;
}

export async function baselineCurrentForStep(client: pg.Client | pg.Pool | pg.PoolClient, params: BaselineCurrentForStepParams): Promise<BaselineCurrentForStepResult[]> {
	const sql = `
	SELECT b.id, b.screenshot_id, s.path, s.sha256
	FROM baselines b JOIN screenshots s ON s.id = b.screenshot_id
	WHERE b.flow_id = $1 AND b.step_index = $2 AND b.superseded_at IS NULL
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.flowId, params.stepIndex] })
		.then(res => res.rows.map(row => mapArrayToBaselineCurrentForStepResult(row)));
}

function mapArrayToBaselineCurrentForStepResult(data: any) {
	const result: BaselineCurrentForStepResult = {
		id: data[0],
		screenshot_id: data[1],
		path: data[2],
		sha256: data[3]
	}
	return result;
}