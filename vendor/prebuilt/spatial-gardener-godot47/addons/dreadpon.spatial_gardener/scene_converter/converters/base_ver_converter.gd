extends RefCounted

enum RunMode {RECREATE, DRY, CONVERT}

const Types = preload('../converter_types.gd')
var GardenerLogger = preload('../../utility/logger.gd')

var logger




func _init():
	logger = GardenerLogger.get_for(self)


func convert_gardener(parsed_scene: Array, run_mode: int, ext_res: Dictionary, sub_res: Dictionary):
	pass
