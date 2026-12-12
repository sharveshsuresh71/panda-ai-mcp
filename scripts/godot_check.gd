# Headless project check for PANDA. Run: godot --headless --path <project> --script res://godot_check.gd
# Prints CHECK_PASS / CHECK_FAIL lines for each addon folder, then quits with 0 (all ok) or 1.
extends SceneTree

func _init() -> void:
	var failed := 0
	# The main scene must load: this is the real "does the project open" test.
	var main_scene := str(ProjectSettings.get_setting("application/run/main_scene", ""))
	if main_scene == "" or not ResourceLoader.exists(main_scene):
		print("CHECK_FAIL main scene missing or unreadable: " + main_scene)
		failed += 1
	elif ResourceLoader.load(main_scene) == null:
		print("CHECK_FAIL main scene failed to load: " + main_scene)
		failed += 1
	else:
		print("CHECK_PASS main scene " + main_scene)
	# A project with no addons folder is valid: there is nothing to check.
	var dir := DirAccess.open("res://addons")
	if dir == null:
		quit(1 if failed > 0 else 0)
		return
	for name in dir.get_directories():
		var base := "res://addons/" + name
		var problems: PackedStringArray = []
		var gdext := _first_file(base, ".gdextension")
		var plugin := base + "/plugin.cfg"
		if gdext != "":
			var cfg := ConfigFile.new()
			if cfg.load(gdext) != OK:
				problems.append("cannot read " + gdext.get_file())
			elif not cfg.has_section_key("configuration", "compatibility_minimum"):
				problems.append("no compatibility_minimum in " + gdext.get_file())
		if FileAccess.file_exists(plugin):
			var pcfg := ConfigFile.new()
			if pcfg.load(plugin) != OK:
				problems.append("bad plugin.cfg")
			elif not pcfg.has_section_key("plugin", "script"):
				problems.append("plugin.cfg has no script entry")
			else:
				var script_path := base + "/" + str(pcfg.get_value("plugin", "script"))
				if not FileAccess.file_exists(script_path):
					problems.append("plugin script missing: " + script_path.get_file())
		if gdext == "" and not FileAccess.file_exists(plugin):
			problems.append("no plugin.cfg or .gdextension")
		if problems.is_empty():
			print("CHECK_PASS " + name)
		else:
			failed += 1
			print("CHECK_FAIL " + name + ": " + "; ".join(problems))
	quit(1 if failed > 0 else 0)

func _first_file(folder: String, suffix: String) -> String:
	var d := DirAccess.open(folder)
	if d == null:
		return ""
	for f in d.get_files():
		if f.ends_with(suffix):
			return folder + "/" + f
	return ""
