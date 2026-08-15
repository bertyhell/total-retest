import pg from 'pg';

export type RrwebListBySessionParams = {
	sessionId: string;
}

export type RrwebListBySessionResult = {
	chunk_index: number;
	events: ArrayBuffer;
	event_count: number;
	byte_length: number;
}

export async function rrwebListBySession(client: pg.Client | pg.Pool | pg.PoolClient, params: RrwebListBySessionParams): Promise<RrwebListBySessionResult[]> {
	const sql = `
	SELECT chunk_index, events, event_count, byte_length
	FROM rrweb_chunks WHERE session_id = $1 ORDER BY chunk_index
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.sessionId] })
		.then(res => res.rows.map(row => mapArrayToRrwebListBySessionResult(row)));
}

function mapArrayToRrwebListBySessionResult(data: any) {
	const result: RrwebListBySessionResult = {
		chunk_index: data[0],
		events: data[1],
		event_count: data[2],
		byte_length: data[3]
	}
	return result;
}