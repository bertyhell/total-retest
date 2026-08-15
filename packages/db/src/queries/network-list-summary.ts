import pg from 'pg';

export type NetworkListSummaryParams = {
	sessionId: string;
}

export type NetworkListSummaryResult = {
	seq: number;
	ts_offset_ms: number;
	method: string;
	url: string;
	status: number;
	duration_ms: number | null;
	failed: boolean;
}

export async function networkListSummary(client: pg.Client | pg.Pool | pg.PoolClient, params: NetworkListSummaryParams): Promise<NetworkListSummaryResult[]> {
	const sql = `
	SELECT seq, ts_offset_ms, method, url, status, duration_ms, failed
	FROM network_records WHERE session_id = $1 ORDER BY seq
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.sessionId] })
		.then(res => res.rows.map(row => mapArrayToNetworkListSummaryResult(row)));
}

function mapArrayToNetworkListSummaryResult(data: any) {
	const result: NetworkListSummaryResult = {
		seq: data[0],
		ts_offset_ms: data[1],
		method: data[2],
		url: data[3],
		status: data[4],
		duration_ms: data[5],
		failed: data[6] != null ? Boolean(data[6]) : data[6]
	}
	return result;
}