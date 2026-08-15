import pg from 'pg';

export type BaselineCurrentForFlowParams = {
	flowId: string;
}

export type BaselineCurrentForFlowResult = {
	id: string;
	step_index: number;
	screenshot_id: string;
	approved_by: string | null;
	approved_at: Date;
	note: string | null;
	path: string;
	width: number | null;
	height: number | null;
	sha256: string;
}

export async function baselineCurrentForFlow(client: pg.Client | pg.Pool | pg.PoolClient, params: BaselineCurrentForFlowParams): Promise<BaselineCurrentForFlowResult[]> {
	const sql = `
	SELECT b.id, b.step_index, b.screenshot_id, b.approved_by, b.approved_at, b.note,
	       s.path, s.width, s.height, s.sha256
	FROM baselines b JOIN screenshots s ON s.id = b.screenshot_id
	WHERE b.flow_id = $1 AND b.superseded_at IS NULL
	ORDER BY b.step_index
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.flowId] })
		.then(res => res.rows.map(row => mapArrayToBaselineCurrentForFlowResult(row)));
}

function mapArrayToBaselineCurrentForFlowResult(data: any) {
	const result: BaselineCurrentForFlowResult = {
		id: data[0],
		step_index: data[1],
		screenshot_id: data[2],
		approved_by: data[3],
		approved_at: new Date(data[4]),
		note: data[5],
		path: data[6],
		width: data[7],
		height: data[8],
		sha256: data[9]
	}
	return result;
}