import pg from 'pg';

export type BaselineHistoryParams = {
	flowId: string;
}

export type BaselineHistoryResult = {
	id: string;
	step_index: number;
	screenshot_id: string;
	run_id: string | null;
	approved_at: Date;
	note: string | null;
	superseded_at: Date | null;
	approved_by_email: string | null;
	path: string;
}

export async function baselineHistory(client: pg.Client | pg.Pool | pg.PoolClient, params: BaselineHistoryParams): Promise<BaselineHistoryResult[]> {
	const sql = `
	SELECT b.id, b.step_index, b.screenshot_id, b.run_id, b.approved_at, b.note,
	       b.superseded_at, u.email AS approved_by_email, s.path
	FROM baselines b
	LEFT JOIN users u ON u.id = b.approved_by
	JOIN screenshots s ON s.id = b.screenshot_id
	WHERE b.flow_id = $1 ORDER BY b.step_index, b.approved_at DESC
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.flowId] })
		.then(res => res.rows.map(row => mapArrayToBaselineHistoryResult(row)));
}

function mapArrayToBaselineHistoryResult(data: any) {
	const result: BaselineHistoryResult = {
		id: data[0],
		step_index: data[1],
		screenshot_id: data[2],
		run_id: data[3],
		approved_at: new Date(data[4]),
		note: data[5],
		superseded_at: data[6] != null ? new Date(data[6]) : data[6],
		approved_by_email: data[7],
		path: data[8]
	}
	return result;
}