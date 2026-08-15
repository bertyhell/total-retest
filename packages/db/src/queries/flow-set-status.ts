import pg from 'pg';

export type FlowSetStatusData = {
	status: ('active' | 'suggested' | 'disabled' | 'deprecated');
}

export type FlowSetStatusParams = {
	id: string;
}

export type FlowSetStatusResult = {
	id: string;
	status: ('active' | 'suggested' | 'disabled' | 'deprecated');
}

export async function flowSetStatus(client: pg.Client | pg.Pool | pg.PoolClient, data: FlowSetStatusData, params: FlowSetStatusParams): Promise<FlowSetStatusResult> {
	const sql = `
	UPDATE flows SET status = $1, updated_at = now()
	WHERE id = $2 AND status <> 'deprecated'
	RETURNING id, status
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.status, params.id] })
		.then(res => mapArrayToFlowSetStatusResult(res.rows[0]));
}

function mapArrayToFlowSetStatusResult(data: any) {
	const result: FlowSetStatusResult = {
		id: data[0],
		status: data[1]
	}
	return result;
}