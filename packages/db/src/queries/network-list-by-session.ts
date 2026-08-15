import pg from 'pg';

export type NetworkListBySessionParams = {
	sessionId: string;
}

export type NetworkListBySessionResult = {
	seq: number;
	ts_offset_ms: number;
	method: string;
	url: string;
	normalized_url: string;
	path_key: string;
	ordinal: number;
	status: number;
	status_text: string | null;
	request_headers: any;
	response_headers: any;
	request_body: ArrayBuffer | null;
	request_body_truncated: boolean;
	request_body_bytes: number | null;
	response_body: ArrayBuffer | null;
	response_body_truncated: boolean;
	response_body_bytes: number | null;
	duration_ms: number | null;
	initiator_type: string | null;
	failed: boolean;
}

export async function networkListBySession(client: pg.Client | pg.Pool | pg.PoolClient, params: NetworkListBySessionParams): Promise<NetworkListBySessionResult[]> {
	const sql = `
	SELECT seq, ts_offset_ms, method, url, normalized_url, path_key, ordinal,
	       status, status_text, request_headers, response_headers,
	       request_body, request_body_truncated, request_body_bytes,
	       response_body, response_body_truncated, response_body_bytes,
	       duration_ms, initiator_type, failed
	FROM network_records WHERE session_id = $1 ORDER BY seq
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.sessionId] })
		.then(res => res.rows.map(row => mapArrayToNetworkListBySessionResult(row)));
}

function mapArrayToNetworkListBySessionResult(data: any) {
	const result: NetworkListBySessionResult = {
		seq: data[0],
		ts_offset_ms: data[1],
		method: data[2],
		url: data[3],
		normalized_url: data[4],
		path_key: data[5],
		ordinal: data[6],
		status: data[7],
		status_text: data[8],
		request_headers: data[9],
		response_headers: data[10],
		request_body: data[11],
		request_body_truncated: data[12] != null ? Boolean(data[12]) : data[12],
		request_body_bytes: data[13],
		response_body: data[14],
		response_body_truncated: data[15] != null ? Boolean(data[15]) : data[15],
		response_body_bytes: data[16],
		duration_ms: data[17],
		initiator_type: data[18],
		failed: data[19] != null ? Boolean(data[19]) : data[19]
	}
	return result;
}