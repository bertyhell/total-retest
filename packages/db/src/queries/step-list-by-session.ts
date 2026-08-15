import pg from 'pg';

export type StepListBySessionParams = {
	sessionId: string;
}

export type StepListBySessionResult = {
	seq: number;
	ts_offset_ms: number;
	type: string;
	target: any | null;
	value: string | null;
	meta: any;
}

export async function stepListBySession(client: pg.Client | pg.Pool | pg.PoolClient, params: StepListBySessionParams): Promise<StepListBySessionResult[]> {
	const sql = `
	SELECT seq, ts_offset_ms, type, target, value, meta
	FROM session_steps WHERE session_id = $1 ORDER BY seq
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.sessionId] })
		.then(res => res.rows.map(row => mapArrayToStepListBySessionResult(row)));
}

function mapArrayToStepListBySessionResult(data: any) {
	const result: StepListBySessionResult = {
		seq: data[0],
		ts_offset_ms: data[1],
		type: data[2],
		target: data[3],
		value: data[4],
		meta: data[5]
	}
	return result;
}