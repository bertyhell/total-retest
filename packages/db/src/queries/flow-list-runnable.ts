import pg from 'pg';

export type FlowListRunnableParams = {
	websiteId: string;
}

export type FlowListRunnableResult = {
	id: string;
	website_id: string;
	session_id: string;
	name: string;
	step_start: number | null;
	step_end: number | null;
	mask_selectors: string[];
}

export async function flowListRunnable(client: pg.Client | pg.Pool | pg.PoolClient, params: FlowListRunnableParams): Promise<FlowListRunnableResult[]> {
	const sql = `
	SELECT id, website_id, session_id, name, step_start, step_end, mask_selectors
	FROM flows WHERE website_id = $1 AND status = 'active' ORDER BY created_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId] })
		.then(res => res.rows.map(row => mapArrayToFlowListRunnableResult(row)));
}

function mapArrayToFlowListRunnableResult(data: any) {
	const result: FlowListRunnableResult = {
		id: data[0],
		website_id: data[1],
		session_id: data[2],
		name: data[3],
		step_start: data[4],
		step_end: data[5],
		mask_selectors: data[6]
	}
	return result;
}