"""Layout della shared memory di Assetto Corsa EVO (ctypes).

Ricostruito dal crate Rust `kerb` (src/ac_evo/structs.rs), che dichiara di seguire
ACE_SharedFileOut_Documentation_v1 (changelog 2026-04-01). Allineamento naturale (#[repr(C)]).
Da verificare sul gioco reale: se le stringhe (driver_name, car_model_name) escono pulite,
gli offset precedenti sono corretti.
"""
import ctypes as C
import mmap

f32, i32, u32, i16, u16, i8, u8, u64, b = (
    C.c_float, C.c_int32, C.c_uint32, C.c_int16, C.c_uint16, C.c_int8, C.c_uint8, C.c_uint64, C.c_bool)
S33 = C.c_char * 33
S15 = C.c_char * 15
V3 = f32 * 3
V4 = f32 * 4


class TyreState(C.Structure):
    _fields_ = [("slip", f32), ("lock", b), ("tyre_pressure", f32), ("tyre_temperature_c", f32),
                ("brake_temperature_c", f32), ("brake_pressure", f32), ("tyre_temperature_left", f32),
                ("tyre_temperature_center", f32), ("tyre_temperature_right", f32),
                ("tyre_compound_front", S33), ("tyre_compound_rear", S33),
                ("tyre_normalized_pressure", f32), ("tyre_normalized_temperature_left", f32),
                ("tyre_normalized_temperature_center", f32), ("tyre_normalized_temperature_right", f32),
                ("brake_normalized_temperature", f32), ("tyre_normalized_temperature_core", f32),
                ("_pad", u8 * 128)]


class DamageState(C.Structure):
    _fields_ = [(n, f32) for n in ("front", "rear", "left", "right", "center",
                                   "susp_lf", "susp_rf", "susp_lr", "susp_rr")] + [("_pad", u8 * 92)]


class PitInfo(C.Structure):
    _fields_ = [(n, i8) for n in ("damage", "fuel", "tyres_lf", "tyres_rf", "tyres_lr", "tyres_rr")] + [
        ("_pad", u8 * 58)]


class Electronics(C.Structure):
    _fields_ = [("tc_level", i8), ("tc_cut_level", i8), ("abs_level", i8), ("esc_level", i8), ("ebb_level", i8),
                ("brake_bias", f32), ("engine_map_level", i8), ("turbo_level", f32), ("ers_deployment_map", i8),
                ("ers_recharge_map", f32), ("is_ers_heat_charging_on", b), ("is_ers_overtake_mode_on", b),
                ("is_drs_open", b), ("diff_power_level", i8), ("diff_coast_level", i8),
                ("front_bump_damper_level", i8), ("front_rebound_damper_level", i8),
                ("rear_bump_damper_level", i8), ("rear_rebound_damper_level", i8), ("is_ignition_on", b),
                ("is_pitlimiter_on", b), ("active_performance_mode", i8), ("_pad", u8 * 88)]


class Instrumentation(C.Structure):
    _fields_ = [("main_light_stage", i8), ("special_light_stage", i8), ("cockpit_light_stage", i8),
                ("wiper_level", i8), ("rain_lights", b), ("direction_light_left", b), ("direction_light_right", b),
                ("flashing_lights", b), ("warning_lights", b), ("selected_display_index", i8),
                ("display_current_page_index", i8 * 16), ("are_headlights_visible", b), ("_pad", u8 * 101)]


class SessionState(C.Structure):
    _fields_ = [("phase_name", S33), ("time_left", S15), ("time_left_ms", i32), ("wait_time", S15),
                ("total_lap", i32), ("current_lap", i32), ("lights_on", i32), ("lights_mode", i32),
                ("lap_length_km", f32), ("end_session_flag", i32), ("time_to_next_session", S15),
                ("disconnected_from_server", b), ("restart_season_enabled", b), ("ui_enable_drive", b),
                ("ui_enable_setup", b), ("is_ready_to_next_blinking", b), ("show_waiting_for_players", b),
                ("_pad", u8 * 143)]


class TimingState(C.Structure):
    _fields_ = [("current_laptime", S15), ("delta_current", S15), ("delta_current_p", i32),
                ("last_laptime", S15), ("delta_last", S15), ("delta_last_p", i32), ("best_laptime", S15),
                ("ideal_laptime", S15), ("total_time", S15), ("is_invalid", b), ("_pad", u8 * 138)]


class AssistsState(C.Structure):
    _fields_ = [("auto_gear", u8), ("auto_blip", u8), ("auto_clutch", u8), ("auto_clutch_on_start", u8),
                ("manual_ignition_e_start", u8), ("auto_pit_limiter", u8), ("standing_start_assist", u8),
                ("auto_steer", f32), ("arcade_stability_control", f32), ("_pad", u8 * 48)]


class Physics(C.Structure):
    _fields_ = [("packet_id", i32), ("gas", f32), ("brake", f32), ("fuel", f32), ("gear", i32), ("rpms", i32),
                ("steer_angle", f32), ("speed_kmh", f32), ("velocity", V3), ("acc_g", V3),
                ("wheel_slip", V4), ("wheel_load", V4), ("wheels_pressure", V4), ("wheel_angular_speed", V4),
                ("tyre_wear", V4), ("tyre_dirty_level", V4), ("tyre_core_temperature", V4), ("camber_rad", V4),
                ("suspension_travel", V4), ("drs", f32), ("tc", f32), ("heading", f32), ("pitch", f32),
                ("roll", f32), ("cg_height", f32), ("car_damage", f32 * 5), ("number_of_tyres_out", i32),
                ("pit_limiter_on", i32), ("abs", f32), ("kers_charge", f32), ("kers_input", f32),
                ("auto_shifter_on", i32), ("ride_height", f32 * 2), ("turbo_boost", f32), ("ballast", f32),
                ("air_density", f32), ("air_temp", f32), ("road_temp", f32), ("local_angular_vel", V3),
                ("final_ff", f32)]  # il resto non serve per la navigazione


class Graphics(C.Structure):
    _fields_ = [
        ("packet_id", i32), ("status", i32), ("focused_car_id_a", u64), ("focused_car_id_b", u64),
        ("player_car_id_a", u64), ("player_car_id_b", u64), ("rpm", u16),
        ("is_rpm_limiter_on", b), ("is_change_up_rpm", b), ("is_change_down_rpm", b), ("tc_active", b),
        ("abs_active", b), ("esc_active", b), ("launch_active", b), ("is_ignition_on", b),
        ("is_engine_running", b), ("kers_is_charging", b), ("is_wrong_way", b), ("is_drs_available", b),
        ("battery_is_charging", b), ("is_max_kj_per_lap_reached", b), ("is_max_charge_kj_per_lap_reached", b),
        ("display_speed_kmh", i16), ("display_speed_mph", i16), ("display_speed_ms", i16),
        ("pitspeeding_delta", f32), ("gear_int", i16), ("rpm_percent", f32), ("gas_percent", f32),
        ("brake_percent", f32), ("handbrake_percent", f32), ("clutch_percent", f32), ("steering_percent", f32),
        ("ffb_strength", f32), ("car_ffb_multiplier", f32), ("water_temperature_percent", f32),
        ("water_pressure_bar", f32), ("fuel_pressure_bar", f32), ("water_temperature_c", i8),
        ("air_temperature_c", i8), ("oil_temperature_c", f32), ("oil_pressure_bar", f32),
        ("exhaust_temperature_c", f32), ("g_forces_x", f32), ("g_forces_y", f32), ("g_forces_z", f32),
        ("turbo_boost", f32), ("turbo_boost_level", f32), ("turbo_boost_perc", f32), ("steer_degrees", i32),
        ("current_km", f32), ("total_km", u32), ("total_driving_time_s", u32), ("time_of_day_hours", i32),
        ("time_of_day_minutes", i32), ("time_of_day_seconds", i32), ("delta_time_ms", i32),
        ("current_lap_time_ms", i32), ("predicted_lap_time_ms", i32), ("fuel_liter_current_quantity", f32),
        ("fuel_liter_current_quantity_percent", f32), ("fuel_liter_per_km", f32), ("km_per_fuel_liter", f32),
        ("current_torque", f32), ("current_bhp", i32), ("tyre_lf", TyreState), ("tyre_rf", TyreState),
        ("tyre_lr", TyreState), ("tyre_rr", TyreState), ("npos", f32), ("kers_charge_perc", f32),
        ("kers_current_perc", f32), ("control_lock_time", f32), ("car_damage", DamageState),
        ("car_location", i32), ("pit_info", PitInfo), ("fuel_liter_used", f32), ("fuel_liter_per_lap", f32),
        ("laps_possible_with_fuel", f32), ("battery_temperature", f32), ("battery_voltage", f32),
        ("instantaneous_fuel_liter_per_km", f32), ("instantaneous_km_per_fuel_liter", f32),
        ("gear_rpm_window", f32), ("instrumentation", Instrumentation),
        ("instrumentation_min_limit", Instrumentation), ("instrumentation_max_limit", Instrumentation),
        ("electronics", Electronics), ("electronics_min_limit", Electronics),
        ("electronics_max_limit", Electronics), ("electronics_is_modifiable", Electronics),
        ("total_lap_count", i32), ("current_pos", u32), ("total_drivers", u32), ("last_laptime_ms", i32),
        ("best_laptime_ms", i32), ("flag", i32), ("global_flag", i32), ("max_gears", u32), ("engine_type", i32),
        ("has_kers", b), ("is_last_lap", b), ("performance_mode_name", S33), ("diff_coast_raw_value", f32),
        ("diff_power_raw_value", f32), ("race_cut_gained_time_ms", i32), ("distance_to_deadline", i32),
        ("race_cut_current_delta", f32), ("session_state", SessionState), ("timing_state", TimingState),
        ("player_ping", i32), ("player_latency", i32), ("player_cpu_usage", i32), ("player_cpu_usage_avg", i32),
        ("player_qos", i32), ("player_qos_avg", i32), ("player_fps", i32), ("player_fps_avg", i32),
        ("driver_name", S33), ("driver_surname", S33), ("car_model_name", S33), ("is_in_pit_box", b),
        ("is_in_pit_lane", b), ("is_valid_lap", b), ("car_coordinates", V3 * 60), ("gap_ahead", f32),
        ("gap_behind", f32), ("active_cars", u8), ("fuel_per_lap", f32), ("fuel_estimated_laps", f32),
        ("assists_state", AssistsState), ("max_fuel", f32), ("max_turbo_boost", f32),
        ("use_single_compound", b), ("car_ids", (u64 * 2) * 60)]


class Static(C.Structure):
    _fields_ = [("sm_version", S15), ("ac_evo_version", S15), ("session", i32), ("session_name", S33),
                ("event_id", u8), ("session_id", u8), ("starting_grip", i32),
                ("starting_ambient_temperature_c", f32), ("starting_ground_temperature_c", f32),
                ("is_static_weather", b), ("is_timed_race", b), ("is_online", b), ("number_of_sessions", i32),
                ("nation", S33), ("longitude", f32), ("latitude", f32), ("track", S33),
                ("track_configuration", S33), ("track_length_m", f32)]


def open_block(tag: str, struct):
    """Apre un blocco della shared memory in sola lettura (il gioco deve essere avviato)."""
    size = C.sizeof(struct)
    mm = mmap.mmap(-1, size, tagname=tag, access=mmap.ACCESS_READ)
    return mm


def read(mm, struct):
    mm.seek(0)
    return struct.from_buffer_copy(mm.read(C.sizeof(struct)))


def s(raw: bytes) -> str:
    return raw.decode("utf-8", "replace") if isinstance(raw, bytes) else str(raw)
