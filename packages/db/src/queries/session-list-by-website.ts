import pg from 'pg';

export type SessionListByWebsiteParams = {
	websiteId: string;
}

export type SessionListByWebsiteResult = {
	id: string;
	label: string | null;
	status: ('recording' | 'complete' | 'abandoned' | 'discarded');
	environment: any;
	step_count: number;
	network_count: number;
	rrweb_event_count: number;
	started_at: Date;
	ended_at: Date | null;
	triaged_at: Date | null;
}

export async function sessionListByWebsite(client: pg.Client | pg.Pool | pg.PoolClient, params: SessionListByWebsiteParams): Promise<SessionListByWebsiteResult[]> {
	const sql = `
	SELECT id, label, status, environment, step_count, network_count, rrweb_event_count,
	       started_at, ended_at, triaged_at
	FROM sessions WHERE website_id = $1 ORDER BY started_at DESC
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.websiteId] })
		.then(res => res.rows.map(row => mapArrayToSessionListByWebsiteResult(row)));
}

function mapArrayToSessionListByWebsiteResult(data: any) {
	const result: SessionListByWebsiteResult = {
		id: data[0],
		label: data[1],
		status: data[2],
		environment: data[3],
		step_count: data[4],
		network_count: data[5],
		rrweb_event_count: data[6],
		started_at: new Date(data[7]),
		ended_at: data[8] != null ? new Date(data[8]) : data[8],
		triaged_at: data[9] != null ? new Date(data[9]) : data[9]
	}
	return result;
}