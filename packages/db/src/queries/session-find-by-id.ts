import pg from 'pg';

export type SessionFindByIdParams = {
	id: string;
}

export type SessionFindByIdResult = {
	id: string;
	website_id: string;
	client_session_id: string;
	label: string | null;
	status: ('recording' | 'complete' | 'abandoned' | 'discarded');
	environment: any;
	initial_state: any;
	custom_values: any | null;
	step_count: number;
	network_count: number;
	rrweb_event_count: number;
	started_at: Date;
	ended_at: Date | null;
	end_reason: string | null;
	triaged_at: Date | null;
}

export async function sessionFindById(client: pg.Client | pg.Pool | pg.PoolClient, params: SessionFindByIdParams): Promise<SessionFindByIdResult[]> {
	const sql = `
	SELECT id, website_id, client_session_id, label, status, environment, initial_state,
	       custom_values, step_count, network_count, rrweb_event_count,
	       started_at, ended_at, end_reason, triaged_at
	FROM sessions WHERE id = $1
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [params.id] })
		.then(res => res.rows.map(row => mapArrayToSessionFindByIdResult(row)));
}

function mapArrayToSessionFindByIdResult(data: any) {
	const result: SessionFindByIdResult = {
		id: data[0],
		website_id: data[1],
		client_session_id: data[2],
		label: data[3],
		status: data[4],
		environment: data[5],
		initial_state: data[6],
		custom_values: data[7],
		step_count: data[8],
		network_count: data[9],
		rrweb_event_count: data[10],
		started_at: new Date(data[11]),
		ended_at: data[12] != null ? new Date(data[12]) : data[12],
		end_reason: data[13],
		triaged_at: data[14] != null ? new Date(data[14]) : data[14]
	}
	return result;
}