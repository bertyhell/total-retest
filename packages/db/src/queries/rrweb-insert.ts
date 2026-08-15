import pg from 'pg';

export type RrwebInsertParams = {
	sessionId: string;
	chunkIndex: number;
	events: ArrayBuffer;
	eventCount: number;
	byteLength: number;
}

export type RrwebInsertResult = {
	session_id: string;
	chunk_index: number;
}

export async function rrwebInsert(client: pg.Client | pg.Pool | pg.PoolClient, params: RrwebInsertParams): Promise<RrwebInsertResult> {
	const sql = `
	INSERT INTO rrweb_chunks (session_id, chunk_index, events, event_count, byte_length)
	VALUES ($1, $2, $3, $4, $5)
	ON CONFLICT (session_id, chunk_index) DO UPDATE SET
	  events = EXCLUDED.events, event_count = EXCLUDED.event_count, byte_length = EXCLUDED.byte_length
	RETURNING session_id, chunk_index
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.sessionId, params.chunkIndex, params.events, params.eventCount, params.byteLength] })
		.then(res => mapArrayToRrwebInsertResult(res.rows[0]));
}

function mapArrayToRrwebInsertResult(data: any) {
	const result: RrwebInsertResult = {
		session_id: data[0],
		chunk_index: data[1]
	}
	return result;
}