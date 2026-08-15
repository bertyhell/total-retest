import pg from 'pg';

export type StepListRangeParams = {
	sessionId: string;
	seqStart: number;
	seqEnd: number;
}

export type StepListRangeResult = {
	seq: number;
	ts_offset_ms: number;
	type: string;
	target: any | null;
	value: string | null;
	meta: any;
}

export async function stepListRange(client: pg.Client | pg.Pool | pg.PoolClient, params: StepListRangeParams): Promise<StepListRangeResult[]> {
	const sql = `
	SELECT seq, ts_offset_ms, type, target, value, meta
	FROM session_steps
	WHERE session_id = $1 AND seq >= $2 AND seq < $3
	ORDER BY seq
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.sessionId, params.seqStart, params.seqEnd] })
		.then(res => res.rows.map(row => mapArrayToStepListRangeResult(row)));
}

function mapArrayToStepListRangeResult(data: any) {
	const result: StepListRangeResult = {
		seq: data[0],
		ts_offset_ms: data[1],
		type: data[2],
		target: data[3],
		value: data[4],
		meta: data[5]
	}
	return result;
}