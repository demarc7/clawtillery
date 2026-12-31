"""Run by Package-Windows.ps1 before cooking. Only M_* and T_* below are generated.

With CLAW_IMPORT set, the full editor imports T_* and stops. The commandlet then builds M_*.
Importing syncs the Content Browser, which asserts in a commandlet because Slate is not running.
"""
import hashlib
import os

import unreal as u

lib = u.MaterialEditingLibrary
assets = u.EditorAssetLibrary
folder = '/Game/Claw'
headless = '-run=' in u.SystemLibrary.get_command_line().lower()
ticket = '' if headless else os.environ.get('CLAW_IMPORT', '')
digests = {}
if not assets.does_directory_exist(folder):
    assets.make_directory(folder)


def pyro(name):
    # Rolling smoke with live flame in its creases, drawn on the quads of ClawPyro.cpp.
    # Vertex colour: flame hue, opacity. UV1: soot, heat. UV2: noise plane. UV3: noise depth, erosion.
    key = folder + '/' + name
    material = assets.load_asset(key) if assets.does_asset_exist(key) else (
        u.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, u.Material, u.MaterialFactoryNew()))
    if not material:
        raise RuntimeError(key)
    lib.delete_all_material_expressions(material)
    material.set_editor_property('two_sided', True)
    material.set_editor_property('blend_mode', u.BlendMode.BLEND_ALPHA_COMPOSITE)
    material.set_editor_property('shading_model', u.MaterialShadingModel.MSM_UNLIT)
    made = []

    def node(typ, **attrs):
        expr = lib.create_material_expression(material, getattr(u, 'MaterialExpression' + typ), -400, 120 * len(made))
        if not expr:
            raise RuntimeError('Cannot create ' + typ)
        made.append(typ)
        for k, v in attrs.items():
            expr.set_editor_property(k, v)
        return expr

    def wire(a, b, slot='', out=''):
        if not lib.connect_material_expressions(a, out, b, slot):
            raise RuntimeError('Connection failed ' + str((a, out, b, slot)))
        return b

    def finish(expr, prop):
        if not lib.connect_material_property(expr, '', getattr(u.MaterialProperty, 'MP_' + prop)):
            raise RuntimeError('Cannot connect ' + prop)

    def value(x):
        return node('Constant', r=float(x)) if isinstance(x, (int, float)) else x

    def both(op, a, b):
        expr = node(op)
        wire(value(a), expr, 'A')
        wire(value(b), expr, 'B')
        return expr

    def mul(first, *rest):
        for item in rest:
            first = both('Multiply', first, item)
        return first

    def add(first, *rest):
        for item in rest:
            first = both('Add', first, item)
        return first

    def sat(expr):
        return wire(expr, node('Saturate'))

    def invert(expr):
        return wire(expr, node('OneMinus'))

    def pick(expr, axes):
        return wire(expr, node('ComponentMask', r='r' in axes, g='g' in axes, b=False, a=False))

    def coords(index):
        return node('TextureCoordinate', coordinate_index=index)

    def rgb(x, y, z):
        return node('Constant3Vector', constant=u.LinearColor(x, y, z, 1))

    def tint(label, x, y, z):
        return node('VectorParameter', parameter_name=label, default_value=u.LinearColor(x, y, z, 1))

    def billow(place, levels):
        # Folded noise: round lobes with sharp creases between them.
        return wire(place, node('Noise', scale=1.0, levels=levels, turbulence=True, output_min=0.0, output_max=1.0))

    colour = node('VertexColor')
    control, drift = coords(1), coords(3)
    soot, heat = pick(control, 'r'), pick(control, 'g')
    offset = mul(both('Subtract', coords(0), .5), 2)
    ball = sat(invert(both('DotProduct', offset, offset)))
    sunward = pick(tint('Sunward', .3, .95, 0), 'rg')

    volume = node('AppendVector')
    wire(coords(2), volume, 'A')
    wire(pick(drift, 'r'), volume, 'B')
    lump = billow(volume, 3)
    # A second look a short step towards the sun tells which side of a lobe is in shadow.
    step = node('AppendVector')
    wire(mul(sunward, .2), step, 'A')
    wire(value(.06), step, 'B')
    veil = billow(add(volume, step), 2)

    # Lumpy outline that breaks into holes as the erosion rises. Always empty at the quad border.
    shape = add(ball, mul(lump, .62), -.5, mul(pick(drift, 'g'), -1.15))
    cover = mul(sat(mul(shape, 3.4)), sat(mul(ball, 4)))

    facing = add(mul(both('DotProduct', offset, sunward), .42), .5)
    light = sat(add(facing, mul(both('Subtract', lump, veil), 1.25), -.06))
    crease = sat(add(mul(lump, 1.3), .25))
    smoke = add(mul(tint('Fill', .34, .3, .38), .9), mul(tint('Key', 1, .8, .6), mul(light, 1.8)))
    smoke = mul(smoke, mul(soot, crease), add(mul(colour, .25), rgb(.75, .67, .79)))

    # Cooling starts on the lobes, so the last fire glows from the creases.
    flame = sat(add(mul(heat, 1.9), mul(lump, -1.15), mul(ball, .3), -.34))
    glow = mul(flame, flame)
    white = mul(glow, glow)
    fire = add(mul(colour, mul(glow, 3.6)), mul(add(mul(colour, .4), rgb(.6, .5, .34)), mul(white, 2.4)))
    mixed = add(mul(smoke, invert(glow)), fire)

    alpha = node('Multiply')
    wire(colour, alpha, 'A', 'A')
    wire(mul(cover, node('DepthFade', fade_distance_default=28.0)), alpha, 'B')
    finish(mul(mixed, alpha), 'EMISSIVE_COLOR')
    finish(mul(alpha, invert(mul(glow, .45))), 'OPACITY')
    lib.layout_material_expressions(material)
    lib.recompile_material(material)
    if not assets.save_loaded_asset(material, only_if_is_dirty=False):
        raise RuntimeError('Material save failed ' + name)
    u.log('Clawtillery generated ' + key)


grounds = 'Timber', 'Stone', 'Grain', 'Slate', 'Lawn', 'Reef', 'Enamel', 'Alloy', 'Frost', 'Felt'
# Order of KINDS in runtime/Facades.cjs. Slope in red and green, brightness in blue. Glass, gloss and steel follow without a picture.
walls = 'Wall_brick', 'Wall_roof', 'Wall_board', 'Wall_plaster', 'Wall_block', 'Wall_leaf', 'Wall_cloth', 'Wall_metal', 'Wall_rock'
WHITE = .4  # Mean brightness in the wall pictures, as in RenderSurfaces.py.
STEEP = 1.5  # Slope at the ends of the relief pictures, the same number as in RenderSurfaces.py.


def surface(name):
    key = folder + '/T_' + name
    project = u.Paths.convert_relative_path_to_full(u.Paths.project_dir())
    source = os.path.join(project, 'Tools', 'Surfaces', name + '.png')
    if '__file__' in globals():
        beside = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'Surfaces', name + '.png')
        source = beside if os.path.isfile(beside) else source
    texture = assets.load_asset(key) if assets.does_asset_exist(key) else None
    if os.path.isfile(source):
        with open(source, 'rb') as stream:
            digest = hashlib.sha256(stream.read()).hexdigest()
        digests[name] = digest
        if not texture or str(assets.get_metadata_tag(texture, 'ClawSource')) != digest:
            if not ticket:
                raise RuntimeError('Surface ' + name + ' must be imported by the full editor. '
                                   'Run Tools/Package-Windows.ps1 -ImportSurfaces')
            task = u.AssetImportTask()
            for k, v in (('filename', source), ('destination_path', folder), ('destination_name', 'T_' + name),
                         ('automated', True), ('replace_existing', True), ('save', False)):
                task.set_editor_property(k, v)
            u.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
            texture = assets.load_asset(key) if assets.does_asset_exist(key) else None
            if texture:
                assets.set_metadata_tag(texture, 'ClawSource', digest)
    if not isinstance(texture, u.Texture2D):
        u.log_warning('Clawtillery surface unavailable, using fallback: ' + name)
        return None
    # RenderSurfaces.py makes the ground pictures seamless. Mirroring would turn every second shingle over.
    relief = name.endswith('_Form') or name in walls
    edge = u.TextureAddress.TA_WRAP if relief or name in grounds else u.TextureAddress.TA_MIRROR
    for k, v in (('srgb', not relief), ('virtual_texture_streaming', False), ('never_stream', True),
                 ('address_x', edge), ('address_y', edge),
                 ('filter', u.TextureFilter.TF_DEFAULT), ('lod_group', u.TextureGroup.TEXTUREGROUP_WORLD),
                 ('mip_gen_settings', u.TextureMipGenSettings.TMGS_SIMPLE_AVERAGE),
                 ('compression_settings', u.TextureCompressionSettings.TC_BC7)):
        if texture.get_editor_property(k) != v:
            texture.set_editor_property(k, v)
    if not assets.save_loaded_asset(texture, only_if_is_dirty=False):
        raise RuntimeError('Texture save failed ' + name)
    return texture


def atelier():
    # Opaque miniature-paint finish for hero props and weapons.
    # ClawStage.cpp sets Wood, Metal, Glaze, Glass, Cloth, Weave, Gem, Axis and Density per finish.
    key = folder + '/M_Atelier'
    material = assets.load_asset(key) if assets.does_asset_exist(key) else (
        u.AssetToolsHelpers.get_asset_tools().create_asset('M_Atelier', folder, u.Material, u.MaterialFactoryNew()))
    if not material:
        raise RuntimeError(key)
    lib.delete_all_material_expressions(material)
    for k, v in (('two_sided', True), ('blend_mode', u.BlendMode.BLEND_OPAQUE),
                 ('shading_model', u.MaterialShadingModel.MSM_DEFAULT_LIT), ('tangent_space_normal', False)):
        material.set_editor_property(k, v)
    made = []

    def node(typ, **attrs):
        made.append(typ)
        expr = lib.create_material_expression(material, getattr(u, 'MaterialExpression' + typ), -400, 140 * len(made))
        if not expr:
            raise RuntimeError('Cannot create ' + typ)
        for k, v in attrs.items():
            expr.set_editor_property(k, v)
        return expr

    def link(a, b, slot=''):
        if not lib.connect_material_expressions(a, '', b, slot):
            raise RuntimeError('Connection failed ' + str((a, b, slot)))
        return b

    def output(expr, prop):
        if not lib.connect_material_property(expr, '', getattr(u.MaterialProperty, 'MP_' + prop)):
            raise RuntimeError('Cannot connect ' + prop)

    def value(x):
        return node('Constant', r=float(x)) if isinstance(x, (int, float)) else x

    def op(kind, a, b):
        expr = node(kind)
        link(value(a), expr, 'A')
        link(value(b), expr, 'B')
        return expr

    def mul(a, *rest):
        for b in rest:
            a = op('Multiply', a, b)
        return a

    def add(a, *rest):
        for b in rest:
            a = op('Add', a, b)
        return a

    def one(kind, a):
        return link(a, node(kind))

    def sat(a):
        return one('Saturate', a)

    def inv(a):
        return one('OneMinus', a)

    def ramp(a, low, high):
        return sat(mul(add(a, -low), 1 / (high - low)))

    def mix(a, b, t):
        expr = op('LinearInterpolate', a, b)
        link(t, expr, 'Alpha')
        return expr

    def vec(x, y, z):
        return node('Constant3Vector', constant=u.LinearColor(x, y, z, 1))

    def param(label, default=0):
        return node('ScalarParameter', parameter_name=label, default_value=float(default))

    def pick(a, axis):
        return link(a, node('ComponentMask', r=axis == 'r', g=axis == 'g', b=axis == 'b', a=False))

    def noise(where, levels):
        return link(where, node('Noise', scale=1.0, levels=levels, turbulence=False, output_min=-1.0, output_max=1.0))

    vc = node('VertexColor')
    base = mul(vc, vc, node('VectorParameter', parameter_name='Tint', default_value=u.LinearColor(1, 1, 1, 1)))
    glow = param('Glow')
    lit = inv(sat(glow))
    metal, clear = param('Metal'), param('Glass')

    # Classify the painted hue, so staves, bands, labels and glass each keep their colour and finish.
    red, green, blue = pick(base, 'r'), pick(base, 'g'), pick(base, 'b')
    peak = op('Max', op('Max', red, green), op('Max', blue, .01))
    chroma = inv(op('Divide', op('Min', op('Min', red, green), blue), peak))
    hue = op('Divide', green, op('Max', red, .01))
    leaf = ramp(op('Divide', op('Subtract', green, op('Max', red, blue)), peak), .04, .2)
    cold = mul(ramp(op('Divide', op('Subtract', blue, red), peak), .1, .4), inv(leaf))
    warm = mul(inv(leaf), inv(cold))
    dark = inv(ramp(peak, .3, .5))
    pale = mul(inv(ramp(chroma, .5, .8)), inv(dark))
    brass = mul(ramp(hue, .36, .5), warm, ramp(chroma, .7, .88), ramp(peak, .12, .4), metal)
    iron = mul(op('Max', cold, inv(ramp(chroma, .25, .5))), dark, metal, inv(clear))
    wood = mul(ramp(hue, .07, .16), warm, ramp(chroma, .55, .75), inv(brass), param('Wood'))
    glass = mul(op('Max', leaf, cold), clear)
    cloth = mul(param('Cloth'), inv(op('Max', brass, iron)))

    # Model-space 3D detail has no projection seams and stays locked to moving weapons.
    # Grain runs up a prop (Axis 0) or along a weapon barrel (Axis 1).
    place = link(node('TextureCoordinate'), node('AppendVector'), 'A')
    link(pick(node('TextureCoordinate', coordinate_index=1), 'r'), place, 'B')
    place = mul(place, param('Density', 1), 100)
    axis = param('Axis')
    figure = noise(mul(place, mix(vec(.35, .35, .03), vec(.03, .35, .35), axis)), 2)
    fibre = noise(mul(place, mix(vec(5, 5, .4), vec(.4, 5, 5), axis)), 2)
    scuff = noise(mul(place, .7), 2)
    depth = node('PixelDepth')
    near = sat(op('Divide', 380, depth))
    fibre = mul(fibre, near, near)
    gloss = param('Glaze', .5)
    # Lathe lines run around bands and barrels. They steer gloss far more than relief.
    brushed = mul(noise(mul(place, mix(vec(.4, .4, 6), vec(6, .4, .4), axis)), 1), near, near)
    # Weapon openings are dark faces across the barrel axis, or pigment that is almost black.
    # The scale keeps the squared derivatives well above the epsilon at 4K.
    local = mul(place, 40)
    spin = op('CrossProduct', one('DDX', local), one('DDY', local))
    end = pick(spin, 'r')
    end = op('Divide', mul(end, end), add(op('DotProduct', spin, spin), 1e-6))
    end = mul(ramp(end, .8, .95), inv(ramp(peak, .08, .16)))
    bore = mul(iron, axis, op('Max', end, inv(ramp(peak, .006, .02))))
    # Jewels and lenses: cold or dark pigment, plus small round stones found by their curvature.
    bend, span = one('DDX', node('VertexNormalWS')), one('DDX', node('WorldPosition'))
    stone = ramp(op('Divide', op('DotProduct', bend, bend), add(op('DotProduct', span, span), 1e-6)), .05, .2)
    gem = mul(param('Gem'), inv(brass), op('Max', op('Max', leaf, cold), op('Max', iron, stone)))
    iron = mul(iron, inv(op('Max', bore, gem)))
    cloth = mul(cloth, inv(gem))
    metals = op('Max', iron, brass)
    pane = op('Max', glass, gem)
    hard = op('Max', pane, metals)
    # Canvas threads and soft folds. Weave stays 0 on yarn and plush weapons.
    woven = mul(param('Weave'), cloth)
    snug = sat(op('Divide', 240, depth))
    thread = mul(op('DotProduct', one('Sine', mul(place, 2)), vec(.33, .33, .33)), snug, snug, woven)
    fold = mul(figure, woven)
    growth = mul(one('Sine', mul(figure, 2.2)), sat(op('Divide', 900, depth)))

    # Pigment: growth rings on wood, tarnish on brass, chipped enamel on iron, depth in glass.
    facing = node('Fresnel', exponent=3.2, base_reflect_fraction=.02)
    shade = mul(base, mix(add(.97, mul(scuff, .08)), add(.93, mul(growth, .15), mul(fibre, .17)), wood))
    shade = mix(shade, mul(vec(1, .74, .34), peak, add(.96, mul(brushed, .08))), mul(brass, .6))
    shade = mix(shade, add(mul(base, 1.6), vec(.05, .055, .065)), mul(ramp(scuff, .38, .5), iron, .1))
    shade = mul(shade, mix(1, mix(.66, 1.3, facing), pane), add(1, mul(facing, cloth, .4)),
                add(1, mul(thread, .25), mul(fold, .12)), mix(1, .04, bore))

    rough = mix(mix(.62, .26, gloss), .62, pale)
    rough = mix(rough, add(.56, mul(growth, .07), mul(fibre, .06)), wood)
    rough = mix(mix(rough, .2, brass), .34, iron)
    rough = mix(mix(rough, .05, pane), .88, cloth)
    rough = add(rough, mul(scuff, mix(.12, .01, hard)), mul(brushed, metals, .07))
    rough = mix(rough, .95, bore)
    rough = link(rough, node('Clamp', min_default=.045, max_default=1.0))
    shine = mix(mix(mix(mix(.5, .36, wood), .75, pane), .22, cloth), 0, bore)

    # Bump from screen derivatives of a height in world units. The epsilon keeps grazing pixels finite.
    height = add(mul(wood, add(mul(growth, .035), mul(fibre, .014))), mul(cloth, fibre, .03),
                 mul(scuff, inv(hard), inv(gloss), .018), mul(brushed, metals, .004),
                 mul(thread, .1), mul(fold, .4))
    face = one('Normalize', node('VertexNormalWS'))
    world = node('WorldPosition')
    dx, dy = one('DDX', world), one('DDY', world)
    across, down = op('CrossProduct', dy, face), op('CrossProduct', face, dx)
    area = op('DotProduct', dx, across)
    slope = add(mul(across, one('DDX', height)), mul(down, one('DDY', height)))
    slope = mul(slope, op('Divide', area, add(mul(area, area), 1e-9)))
    slope = link(slope, node('Clamp', min_default=-.45, max_default=.45))
    output(mul(one('Normalize', op('Subtract', face, slope)), node('TwoSidedSign')), 'NORMAL')

    output(mul(shade, lit), 'BASE_COLOR')
    output(mul(sat(add(mul(brass, .92), mul(iron, .6), mul(gem, .35))), lit), 'METALLIC')
    output(rough, 'ROUGHNESS')
    output(shine, 'SPECULAR')
    # Same faint rim as M_Solid, plus a little light carried through the edge of glass.
    edge = node('Fresnel', exponent=4.2, base_reflect_fraction=.015)
    output(add(mul(base, glow), mul(edge, inv(bore), vec(.05, .053, .058)), mul(base, facing, glass, .22)), 'EMISSIVE_COLOR')
    lib.layout_material_expressions(material)
    lib.recompile_material(material)
    if not assets.save_loaded_asset(material, only_if_is_dirty=False):
        raise RuntimeError('Material save failed M_Atelier')
    u.log('Clawtillery generated ' + key)


skins = {}
# Same names as $Surfaces in Package-Windows.ps1. Three skies come from Brief30.json, RenderLagoon.py paints the fourth.
labels = ('Timber', 'Stone', 'Grain', 'Lawn', 'Enamel', 'Slate', 'Felt', 'Reef', 'Alloy', 'Frost',
          'Sunset', 'Day', 'Night', 'Lagoon', 'Pelt',
          'Inlay_tavern', 'Inlay_winter', 'Inlay_pirates', 'Inlay_backyard', 'Inlay_market', 'Inlay_orbit', 'Inlay_harbor', 'Inlay_lounge', 'Inlay_kitchen', 'Inlay_bath', 'Inlay_rooftops', 'Inlay_aquarium', 'Inlay_abbey', 'Inlay_hirnsdorf', 'Inlay_graz', 'Inlay_schloss', 'Inlay_weedshop', 'Inlay_casa', 'Inlay_hdorf', 'Inlay_b54', 'Inlay_tankstelle', 'Inlay_screens') + tuple(name + '_Form' for name in grounds) + walls
for label in labels:
    loaded = surface(label)
    if loaded:
        skins[label] = loaded


def sky(name, lite=False):
    """Unlit is_sky dome for AClawStage::DressSky.

    UV0 addresses half a panorama that the sampler mirrors around the sun azimuth.
    UV1.x is the elevation: -1 nadir, 0 horizon, 1 zenith.
    The lite variant drops the highlight expansion, the sun halo and the tinted haze.
    """
    key = folder + '/' + name
    material = assets.load_asset(key) if assets.does_asset_exist(key) else (
        u.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, u.Material, u.MaterialFactoryNew()))
    if not material:
        raise RuntimeError(key)
    lib.delete_all_material_expressions(material)
    for k, v in (('two_sided', True), ('blend_mode', u.BlendMode.BLEND_OPAQUE),
                 ('shading_model', u.MaterialShadingModel.MSM_UNLIT), ('is_sky', True)):
        material.set_editor_property(k, v)
    count = [0]

    def node(typ, **attrs):
        # The final layout call arranges the graph, positions only need to differ.
        count[0] += 1
        expr = lib.create_material_expression(material, getattr(u, 'MaterialExpression' + typ), -200 * count[0], 0)
        if not expr:
            raise RuntimeError('Cannot create ' + typ)
        for k, v in attrs.items():
            expr.set_editor_property(k, v)
        return expr

    def link(a, b, slot=''):
        if not lib.connect_material_expressions(a, '', b, slot):
            raise RuntimeError('Sky connection failed ' + str((a, b, slot)))
        return b

    def binary(op, a, b):
        expr = node(op)
        link(a, expr, 'A')
        link(b, expr, 'B')
        return expr

    def mul(a, b):
        return binary('Multiply', a, b)

    def add(a, b):
        return binary('Add', a, b)

    def number(x):
        return node('Constant', r=float(x))

    def scalar(label, value):
        return node('ScalarParameter', parameter_name=label, default_value=float(value))

    def vector(label, x, y, z):
        return node('VectorParameter', parameter_name=label, default_value=u.LinearColor(x, y, z, 1))

    def first(expr):
        return link(expr, node('ComponentMask', r=True, g=False, b=False, a=False))

    def sat(expr):
        return link(expr, node('Saturate'))

    def ease(expr):
        # Smoothstep without visible bands at either end.
        t = sat(expr)
        return mul(mul(t, t), add(number(3), mul(t, number(-2))))

    def blend(a, b, t):
        return link(t, binary('LinearInterpolate', a, b), 'Alpha')

    def tap(coords, level=None):
        attrs = {'texture': skins['Sunset'], 'sampler_type': u.MaterialSamplerType.SAMPLERTYPE_COLOR,
                 'sampler_source': u.SamplerSourceMode.SSM_FROM_TEXTURE_ASSET, 'parameter_name': 'Panorama'}
        if level is not None:
            attrs['mip_value_mode'] = u.TextureMipValueMode.TMVM_MIP_LEVEL
            attrs['const_mip_value'] = level
        return link(coords, node('TextureSampleParameter2D', **attrs))

    uv = node('TextureCoordinate')
    rise = first(node('TextureCoordinate', coordinate_index=1))
    grade = mul(vector('Tint', 1, 1, 1), scalar('Gain', 1))
    mist = vector('Mist', .42, .4, .5)
    body = tap(uv)
    if not lite:
        # Settle image grain: faint contrast against a coarser mip fades, stars and rims stay.
        weights = node('Constant3Vector', constant=u.LinearColor(.3, .59, .11, 1))
        calm = tap(uv, 2)
        detail = binary('Subtract', body, calm)
        shift = link(binary('DotProduct', detail, weights), node('Abs'))
        ratio = binary('Divide', shift, add(binary('DotProduct', calm, weights), number(.02)))
        body = add(calm, mul(detail, sat(add(mul(ratio, number(5)), number(-.4)))))
        # Expand bright rims and stars beyond 1 so that bloom picks them up.
        luma = binary('DotProduct', body, node('Constant3Vector', constant=u.LinearColor(.3, .59, .11, 1)))
        crest = sat(mul(add(luma, number(-.42)), number(1.9)))
        body = mul(body, add(number(1), mul(mul(crest, crest), scalar('Flare', 1))))
    # All columns meet at the zenith. Fade to the average of the top rows before they pinch.
    crown = tap(node('Constant2Vector', r=.5, g=.06), 8)
    body = blend(body, crown, ease(add(mul(rise, number(2.8)), number(-1.4))))
    # The night picture is neon blue. DressSky takes part of its colour out.
    plain = binary('DotProduct', body, node('Constant3Vector', constant=u.LinearColor(.3, .59, .11, 1)))
    body = mul(blend(plain, body, scalar('Colour', 1)), grade)
    low = mist
    if not lite:
        # Backlight around the real key light. It scales the painted clouds and keeps their detail.
        away = mul(vector('Sunward', 1, 0, .3), number(-1))
        lobes = [sat(binary('DotProduct', node('CameraVectorWS'), away))]
        for _ in range(6):
            lobes.append(mul(lobes[-1], lobes[-1]))
        halo = add(mul(lobes[2], number(.3)), mul(lobes[6], number(1.4)))
        body = add(body, mul(mul(vector('Beam', 1, .9, .75), halo), add(body, number(.06))))
        # The haze keeps the warm and cool sides of the image and meets the level fog halfway.
        ring = node('AppendVector')
        link(first(uv), ring, 'A')
        link(number(.7), ring, 'B')
        low = blend(mul(tap(ring, 6), grade), mist, number(.45))
    # A veil over the lowest ten degrees, solid haze from six degrees below the horizon.
    veil = mul(ease(add(number(1), mul(rise, number(-9)))), scalar('Veil', .5))
    under = ease(mul(rise, number(-14)))
    final = blend(body, low, binary('Max', veil, under))
    if not lib.connect_material_property(final, '', u.MaterialProperty.MP_EMISSIVE_COLOR):
        raise RuntimeError('Cannot connect sky emissive')
    lib.layout_material_expressions(material)
    lib.recompile_material(material)
    if not assets.save_loaded_asset(material, only_if_is_dirty=False):
        raise RuntimeError('Material save failed ' + name)
    u.log('Clawtillery generated ' + key)


def generate(name, water=False, spark=False, solid=False, ground=False, fur=False, lite=False, matt=False):
    key = folder + '/' + name
    material = assets.load_asset(key) if assets.does_asset_exist(key) else (
        u.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, u.Material, u.MaterialFactoryNew()))
    if not material:
        raise RuntimeError(key)
    lib.delete_all_material_expressions(material)
    material.set_editor_property('two_sided', True)
    material.set_editor_property('blend_mode', u.BlendMode.BLEND_ALPHA_COMPOSITE if spark else
                                 u.BlendMode.BLEND_OPAQUE if water or solid else u.BlendMode.BLEND_MASKED)
    material.set_editor_property('shading_model', u.MaterialShadingModel.MSM_UNLIT if spark else
                                 u.MaterialShadingModel.MSM_DEFAULT_LIT)
    material.set_editor_property('dither_opacity_mask', not (water or spark or solid))
    textured = ground and not lite and 'Grain' in skins and 'Grain_Form' in skins
    material.set_editor_property('tangent_space_normal', not (water or textured))
    column = {}

    def node(typ, x, **attrs):
        y = column.get(x, -600)
        column[x] = y + 230
        expr = lib.create_material_expression(material, getattr(u, 'MaterialExpression' + typ), x, y)
        if not expr:
            raise RuntimeError('Cannot create ' + typ)
        for k, v in attrs.items():
            expr.set_editor_property(k, v)
        return expr

    def link(a, b, slot='', out=''):
        if not lib.connect_material_expressions(a, out, b, slot):
            raise RuntimeError('Connection failed ' + str((a, out, b, slot)))
        return b

    def output(expr, prop):
        if not lib.connect_material_property(expr, '', getattr(u.MaterialProperty, 'MP_' + prop)):
            raise RuntimeError('Cannot connect ' + prop)

    def number(x):
        return node('Constant', -2600, r=float(x))

    def binary(op, a, b, x):
        expr = node(op, x)
        link(a, expr, 'A')
        link(b, expr, 'B')
        return expr

    def mul(a, b, x=-950):
        return binary('Multiply', a, b, x)

    def add(a, b, x=-680):
        return binary('Add', a, b, x)

    def vec(x, y, z):
        return node('Constant3Vector', -2600, constant=u.LinearColor(x, y, z, 1))

    def param(label, value):
        return node('ScalarParameter', -2200, parameter_name=label, default_value=float(value))

    vc = node('VertexColor', -2600)
    uv = node('TextureCoordinate', -2600)
    if spark:
        centre = node('Constant2Vector', -2600, r=.5, g=.5)
        offset = binary('Subtract', uv, centre, -2250)
        radius2 = binary('DotProduct', offset, offset, -2000)
        inner = link(mul(radius2, number(4), -1750), node('OneMinus', -1500))
        mask = link(inner, node('Saturate', -1300))
        hot = mul(mask, mask, -1050)
        soft = mul(hot, node('DepthFade', -2600, fade_distance_default=16.0), -900)
        alpha = node('Multiply', -780)
        link(vc, alpha, 'A', 'A')
        link(soft, alpha, 'B')
        peak = node('ComponentMask', -2200, r=True, g=False, b=False, a=False)
        link(node('TextureCoordinate', -2600, coordinate_index=1), peak)
        colour = mul(vc, peak, -1700)
        luma = binary('DotProduct', colour, vec(.3, .55, .15), -1400)
        cover = link(link(luma, node('Saturate', -1200)), node('OneMinus', -1050))
        output(mul(alpha, cover, -500), 'OPACITY')
        # UV1.y adds a white-hot core to streaks and shock fronts. Plain dots and sky banks leave it at 0.
        heat = node('ComponentMask', -2200, r=False, g=True, b=False, a=False)
        link(node('TextureCoordinate', -2600, coordinate_index=1), heat)
        core = mul(mul(hot, hot, -900), heat, -800)
        glare = mul(add(colour, vec(.5, .42, .3), -1200), mul(core, number(1.4), -760), -700)
        output(mul(mul(add(colour, glare, -640), number(1.6), -560), alpha, -400), 'EMISSIVE_COLOR')
    else:
        tint = node('VectorParameter', -2600, parameter_name='Tint', default_value=u.LinearColor(1, 1, 1, 1))
        base = mul(mul(vc, vc, -2400), tint, -2200)
        edge = node('Fresnel', -1700, exponent=4.2, base_reflect_fraction=.015)
        if water:
            # Lengths are world units. Sine and Cosine nodes take whole cycles.
            import math

            def sat(expr):
                return link(expr, node('Saturate', -1000))

            def flip(expr):
                return link(expr, node('OneMinus', -900))

            def mix(a, b, t):
                return link(t, binary('LinearInterpolate', a, b, -800), 'Alpha')

            def pick(expr, axes):
                return link(expr, node('ComponentMask', -2300, r='r' in axes, g='g' in axes, b='b' in axes, a=False))

            def vector(label, x, y, z):
                return node('VectorParameter', -2600, parameter_name=label, default_value=u.LinearColor(x, y, z, 1))

            def tally(sofar, expr):
                return expr if sofar is None else add(sofar, expr)

            clock = node('Time', -2600)
            world = node('WorldPosition', -2900)
            plane = pick(world, 'rg')
            view = node('CameraVectorWS', -2600)

            # Approximate pixel footprint, softened for grazing views.
            tilt = binary('Max', pick(view, 'b'), number(.012), -2200)
            foot = binary('Divide', mul(node('PixelDepth', -2600), number(.0012), -2200),
                          link(tilt, node('SquareRoot', -2000)), -1900)

            def visible(size):
                # Fade detail out before it shrinks to the pixel grid.
                return sat(add(mul(foot, number(-4.0 / size), -1700), number(1.6), -1500))

            # Slow gusts roughen some patches and calm others.
            gust = link(add(world, mul(clock, vec(-19, -27, 5), -2400), -2200), node(
                'Noise', -2000, scale=.0042, levels=1 if lite else 2, turbulence=False, output_min=0.0, output_max=1.0))
            breeze = add(number(.55), mul(gust, number(.9)))

            # Wave length, heading in degrees and slope. Speed follows the deep-water
            # relation. Every wave drags the shorter ones towards its crest, which
            # breaks up the regular grid a plain sum of sines would show.
            # Only the first two waves move vertices, so their phase stays free of pixel inputs.
            spot, swell, crest, slope, kept, total = plane, None, None, None, None, 0.0
            comb = None
            for rank, (size, heading, steep) in enumerate((
                    (352, 56, .039), (213, 148, .027), (137, 23, .034), (91, 78, .038),
                    (63, 131, .036), (44.7, 8, .042), (31.3, 97, .044), (22.9, 47, .046),
                    (16.1, -31, .044), (11.7, 118, .042), (8.3, 66, .038), (6.1, 19, .034))):
                if lite and rank > 6:
                    # Skipped ripples still widen the highlight.
                    total += steep * steep
                    continue
                dx, dy = math.cos(math.radians(heading)), math.sin(math.radians(heading))
                axis = node('Constant2Vector', -2600, r=dx / size, g=dy / size)
                turn = add(binary('DotProduct', spot, axis, -2200),
                           mul(clock, number(-math.sqrt(40.0 / size)), -2200), -1930)
                push = node('Constant2Vector', -2600, r=-dx * steep, g=-dy * steep)
                swing = link(turn, node('Cosine', -1400))
                lean = mul(swing, push, -1200)
                spot = add(spot, mul(lean, number(size * .6), -1700), -1500)
                if rank < 5:
                    rise = link(turn, node('Sine', -1400))
                    crest = tally(crest, mul(rise, number((.4, .2, .26, .24, .2)[rank])))
                    if rank < 2:
                        swell = tally(swell, mul(rise, number((1, .42)[rank])))
                clear = visible(size)
                if not lite and rank in (5, 7, 10):
                    # The same ripples also comb the sunlight into streaks.
                    comb = tally(comb, mul(mul(swing, clear), number({5: .3, 7: .45, 10: .25}[rank])))
                slope = tally(slope, mul(lean, clear if rank < 2 else mul(clear, breeze)))
                kept = tally(kept, mul(clear, number(steep * steep)))
                total += steep * steep
            normal = node('AppendVector', -500)
            link(slope, normal, 'A')
            link(number(1), normal, 'B')
            facet = link(normal, node('Normalize', -300))
            if lite:
                output(facet, 'NORMAL')  # The high tier adds foam relief first, see below.
            # Low swell keeps the waterline steady against the beach.
            output(mul(swell, vec(0, 0, 1.4)), 'WORLD_POSITION_OFFSET')

            # Slopes too small to draw widen the highlight instead of shimmering.
            spread = add(add(number(total + .0003), mul(kept, number(-1))), mul(gust, number(.0005)))
            rough = link(binary('Max', spread, number(.0003), -700), node('Power', -500, const_exponent=.25))

            # Shoreline distance from AClawStage::TraceCoast. Shore stays 0 until it is charted.
            chart = vector('Chart', 0, 0, 0)
            place = sat(mul(binary('Subtract', plane, pick(chart, 'rg'), -2300), pick(chart, 'b'), -2100))
            span = pick(link(place, node('TextureSampleParameter2D', -1900, parameter_name='Coast')), 'r')
            land = mul(flip(span), param('Shore', 0), -1500)
            # Gusts bend the shelf edge so the shallows do not trace the coast like a contour line.
            rim = sat(add(land, mul(mul(land, flip(land)), add(mul(gust, number(1.5)), number(-.75)))))
            bank = sat(mul(rim, number(1.65)))
            shelf = mul(mul(bank, bank), add(number(3), mul(bank, number(-2))))
            shoal = mul(rim, rim, -1400)
            reach = mul(flip(land), number(220), -1300)

            # The liquid of the venue, written by ClawScene::Pour. Nature: 1 / foam width, marbling, clarity.
            # Habit: drifting suds, glow, rollers. The defaults match its fallback row.
            nature, habit = vector('Nature', 1 / 28, .15, .2), vector('Habit', .1, .08, .6)

            # Foam: a ragged contact line, rollers heading for the beach and rare whitecaps.
            froth = link(add(world, mul(clock, vec(4, 6, 3), -2400), -2200), node(
                'Noise', -2000, scale=.085, levels=1 if lite else 2, turbulence=True, output_min=0.0, output_max=1.0))
            lace = mix(number(.32), froth, visible(16))
            surge = link(add(mul(clock, number(.11)), mul(gust, number(1.7))), node('Sine', -1400))
            ragged = add(mul(crest, number(5)), mul(gust, number(9)))
            wash = add(add(reach, mul(surge, number(6))), ragged)
            lap = mul(wash, pick(nature, 'r'))
            contact = mul(sat(binary('Subtract', number(1.35), lap, -900)), number(.82))
            # Sawtooth rollers: a steep front facing the beach and a fading trail behind it.
            phase = link(add(add(mul(reach, number(1 / 62)), mul(clock, number(.1))),
                             add(mul(gust, number(1.4)), mul(crest, number(.09)))), node('Frac', -1400))
            tail = flip(phase)
            front = mul(mul(tail, tail), sat(mul(phase, number(9))))
            zone = mul(sat(add(mul(land, number(2.4)), number(-.75))), pick(habit, 'b'))
            broken = sat(add(add(mul(crest, number(.7)), mul(gust, number(1.6))), number(-.25)))
            roll = mul(mul(front, zone), mul(broken, number(.95)))
            cap = mul(mul(sat(add(mul(crest, number(1.9)), number(-1.35))),
                          sat(add(mul(gust, number(3)), number(-1.4)))), visible(60))
            # The lace erodes weak foam to threads and leaves strong foam closed.
            suds = mul(sat(add(mul(gust, number(4)), number(-2))), mul(pick(habit, 'r'), number(.7)))
            strength = sat(add(add(add(contact, roll), mul(cap, number(.5))), suds))
            foam = sat(mul(add(strength, mul(lace, number(-1))), number(2.8)))
            if not lite:
                # Thick foam piles up, weak foam drains into a web. Both reuse the lace noise.
                near = visible(16)
                rest = add(strength, mul(lace, number(-1)))
                crown = sat(mul(rest, number(1.3)))
                web = link(add(lace, number(-.4)), node('Abs', -900))
                web = sat(add(number(1), mul(web, number(-10))))
                web = mul(mul(mul(web, web), sat(mul(strength, number(1.8)))), mul(near, number(.34)))
                hem = mul(sat(add(mul(rest, number(2.2)), number(.5))), sat(mul(strength, number(3))))
                hem = mul(hem, flip(foam))
                foam = binary('Max', foam, web, -700)
                # Glassy face ahead of each roller. It closes on both sides, so the phase wrap stays hidden.
                wall = sat(add(mul(phase, number(3.4)), number(-2.4)))
                wall = mul(mul(mul(wall, wall), sat(mul(tail, number(14)))), mul(zone, broken))
                wall = mul(wall, mul(visible(60), flip(foam)))
                # Foam stands proud of the water. The epsilon keeps grazing pixels finite.
                pile = mul(add(mul(foam, number(.6)), mul(crown, number(.9))), near)
                above = vec(0, 0, 1)
                du, dv = link(world, node('DDX', -2000)), link(world, node('DDY', -2000))
                across = binary('CrossProduct', dv, above, -1800)
                down = binary('CrossProduct', above, du, -1800)
                area = binary('DotProduct', du, across, -1600)
                bump = add(mul(across, link(pile, node('DDX', -600))), mul(down, link(pile, node('DDY', -600))))
                bump = mul(bump, binary('Divide', area, add(mul(area, area), number(1e-9)), -1400))
                bump = link(bump, node('Clamp', -500, min_default=-.34, max_default=.34))
                crust = binary('Subtract', mix(normal, above, mul(foam, number(.5))), bump, -450)
                output(link(crust, node('Normalize', -300)), 'NORMAL')

            # Thin level lines of drifting noise, bent by the surface slope. Clear liquids show them
            # as caustics near the shore, opaque ones as marbling everywhere.
            lucid = pick(nature, 'b')
            if lite:
                pool = sat(add(number(1), mul(lace, number(-4))))
                caustic = mul(pool, pool)
            else:
                bent = add(world, mul(normal, vec(55, 55, 0)))
                caustic = None
                for fine, drift in ((.043, vec(3, -2, 6)), (.067, vec(-4, 3, -5))):
                    ring = link(add(bent, mul(clock, drift)), node(
                        'Noise', -1500, scale=fine, levels=1, turbulence=False, output_min=0.0, output_max=1.0))
                    ring = add(ring, number(-.5))
                    ring = sat(add(number(1), mul(mul(ring, ring), number(-70))))
                    caustic = tally(caustic, mul(mul(ring, ring), number(.6)))
            net = mix(number(.22), caustic, visible(20))
            caustic = mul(net, mul(sat(mul(rim, number(1.5))), lucid))

            # Venue colours. Gusts only shade the deep tone, so the hue holds up to the horizon.
            deep = mul(vector('Deep', .04, .046, .038), add(number(.86), mul(gust, number(.28))))
            lagoon, cream = vector('Shoal', .15, .17, .14), vector('Froth', .74, .73, .66)
            sand = mix(lagoon, cream, number(.2))
            tone = sat(add(shelf, add(mul(crest, number(.09)), mul(gust, number(.12)))))
            body = mix(mix(deep, lagoon, tone), sand, sat(add(shoal, mul(strength, number(.3)))))
            body = mix(body, cream, mul(net, pick(nature, 'g')))
            body = mix(body, mul(lagoon, number(2.2)), mul(caustic, number(.5)))
            if not lite:
                # Dark troughs and clear shoulders. Only clear liquids get the cool tint.
                heave = sat(add(mul(crest, mul(visible(63), number(.6))), number(.5)))
                trough = mix(vec(.86, .86, .86), vec(.77, .85, .94), lucid)
                heave = mix(trough, vec(1.08, 1.08, 1.08), heave)
                body = mul(body, mix(heave, vec(1, 1, 1), mul(shelf, number(.7))))
                body = mix(body, mix(deep, lagoon, number(.5)), mul(wall, number(.45)))
                body = mul(body, add(number(1), mul(hem, number(-.2))))
            # Contact shadow just outside the foam. It follows the same ragged line, so the edge
            # stands out on pale milk as well as on dark beer.
            shade = sat(binary('Subtract', number(1.55), mul(lap, number(.55)), -900))
            body = mul(body, add(number(1), mul(shade, number(-.4))))
            # Flat views from behind a cat must keep the hue, so grazing angles darken only a little.
            sunk = mul(body, add(number(1), mul(edge, number(-.3))))
            if not lite:
                # Thin foam lets the liquid show through, thick foam dries to a warm white.
                cream = mix(mix(lagoon, cream, number(.68)), mul(cream, vec(1, .99, .96)), crown)
            output(mix(sunk, cream, mul(foam, number(.93))), 'BASE_COLOR')
            output(mix(rough, number(.72), foam), 'ROUGHNESS')
            output(number(.3), 'SPECULAR')

            # Ambient scatter, a trace of horizon sheen and sunlight through the crests.
            horizon = vector('Horizon', .24, .52, .64)
            beam = vector('Beam', 0, 0, 0)
            sunward = vector('Key', 0, 0, 1)
            ray = sat(mul(binary('DotProduct', view, sunward, -1600), number(-1)))
            ray = mul(ray, ray)
            ray = mul(ray, ray)
            through = mul(mul(lagoon, beam), mul(ray, sat(add(mul(crest, number(.5)), number(.35)))))
            if not lite:
                through = add(through, mul(mul(lagoon, beam), mul(wall, add(number(.3), mul(ray, number(.8))))))
            sheen = mul(mul(edge, mix(horizon, lagoon, number(.5))), add(number(.14), mul(gust, number(.14))))
            haze = add(mul(body, add(mul(horizon, number(.24)), pick(habit, 'g'))), sheen)
            # Broad sun lane, broken up by gusts. Its normal is already faded by pixel footprint.
            halfway = link(add(view, sunward), node('Normalize', -1200))
            lobe = link(sat(binary('DotProduct', facet, halfway, -1100)), node('Power', -950, const_exponent=110.0))
            streak = sat(add(add(mul(gust, number(2.2)), mul(crest, number(.35))), number(-.6)))
            if lite:
                glitter = mul(mul(mul(lobe, streak), flip(foam)), number(.34))
            else:
                # Silver lane with gold threads. Gold fades with the ripples that carry it.
                thread = sat(add(mul(comb, number(1.9)), number(-.3)))
                thread = mix(number(.2), mul(thread, thread), visible(20))
                silver = mul(vec(.9, .97, 1.06), mul(lobe, add(number(.18), mul(thread, number(.24)))))
                gold = mul(mul(mul(lobe, lobe), mul(thread, number(.42))), mul(kept, number(1 / total)))
                gold = mul(vec(1.2, .9, .5), gold)
                glitter = mul(mul(add(silver, gold), streak), flip(foam))
            lumen = mul(body, mul(mul(shelf, lucid), number(.13)))
            sunlit = mul(beam, add(lumen, glitter))
            output(add(add(haze, mul(through, number(.24))), sunlit, -300), 'EMISSIVE_COLOR')
        else:
            glow = param('Glow', 0)
            lit = link(link(glow, node('Saturate', -1900)), node('OneMinus', -1700))
            up = node('ComponentMask', -2300, r=False, g=False, b=True, a=False)
            link(node('VertexNormalWS', -2600), up)

            def blend(a, b, t, x=-820):
                return link(t, binary('LinearInterpolate', a, b, x), 'Alpha')

            def sat(expr):
                return link(expr, node('Saturate', -1300))

            if textured:
                def pick(expr, axes):
                    return link(expr, node('ComponentMask', -2300, r='r' in axes, g='g' in axes, b='b' in axes, a=False))

                def invert(expr):
                    return link(expr, node('OneMinus', -1150))

                def grey(expr):
                    return binary('DotProduct', expr, vec(.3, .59, .11), -1400)

                def limit(expr, low, high):
                    return link(expr, node('Clamp', -1100, min_default=low, max_default=high))

                def tap(coords, label=None, level=None):
                    attrs = {'texture': skins['Grain'], 'sampler_type': u.MaterialSamplerType.SAMPLERTYPE_COLOR,
                             'sampler_source': u.SamplerSourceMode.SSM_FROM_TEXTURE_ASSET}
                    if label:
                        attrs['parameter_name'] = label
                    if level is not None:
                        attrs['mip_value_mode'] = u.TextureMipValueMode.TMVM_MIP_LEVEL
                        attrs['const_mip_value'] = level
                    return link(coords, node('TextureSampleParameter2D' if label else 'TextureSample', -1800, **attrs))

                def form(coords, label='Form'):
                    # Slope along both picture axes and, in blue, the roughness.
                    return link(coords, node('TextureSampleParameter2D', -1800, parameter_name=label,
                                             texture=skins['Grain_Form'],
                                             sampler_type=u.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR,
                                             sampler_source=u.SamplerSourceMode.SSM_FROM_TEXTURE_ASSET))

                def tilt(shot):
                    return mul(add(pick(shot, 'rg'), number(-.5)), number(2 * STEEP), -1200)

                def bumps(coords, step, centre, mean):
                    pair = node('AppendVector', -1000)
                    for slot, dx, dy in (('A', step, 0.0), ('B', 0.0, step)):
                        moved = add(coords, node('Constant2Vector', -2600, r=dx, g=dy), -2000)
                        link(binary('Subtract', grey(tap(moved)), centre, -1200), pair, slot)
                    return binary('Divide', pair, mean, -900)

                world = node('WorldPosition', -2900)
                plan = pick(world, 'rg')
                tile = param('Tile', 1 / 54)
                wide = mul(plan, tile, -2100)
                drape = mul(plan, number(1 / 54), -2100)
                fine = mul(plan, number(1 / 13.1), -2100)
                face = link(node('VertexNormalWS', -2600), node('Normalize', -2400))
                reach = link(face, node('Abs', -2300))
                top = sat(mul(add(pick(reach, 'b'), number(-.45)), number(5)))
                turn = sat(add(mul(binary('Subtract', pick(reach, 'r'), pick(reach, 'g'), -2000), number(4)), number(.5)))

                floor = vec(.02, .02, .02)
                mean = binary('Max', tap(wide, 'Surface', 9), floor, -1500)
                calm = binary('Max', tap(fine, None, 11), floor, -1500)
                wild, dune = param('Wild', 0), param('Dune', 0)
                meadow, relit = param('Meadow', 0), param('Lift', 0)

                def cloud(scale, low, high, levels=1, stretch=None, shift=0.0):
                    expr = node('Noise', -2600, scale=scale, levels=levels, turbulence=False,
                                output_min=float(low), output_max=float(high))
                    if stretch is None:
                        return expr
                    return link(add(mul(world, vec(stretch, stretch, 1), -2800), vec(0, 0, shift), -2700), expr)

                mix = sat(cloud(.019, -1, 2, 2))
                broad = sat(cloud(.0065, -1, 2))
                stray = tap(mul(plan, node('Constant2Vector', -2600, r=1 / 143, g=-1 / 119), -2100))
                stray = binary('Divide', stray, calm, -1200)
                lane, file = mul(pick(world, 'rb'), tile), mul(pick(world, 'gb'), tile)
                main = tap(wide, 'Surface')
                north, east = tap(lane, 'Surface'), tap(file, 'Surface')
                wall = blend(north, east, turn)
                under, ahead, aside = form(wide), form(lane), form(file)
                body = blend(binary('Divide', wall, mean, -1200),
                             blend(binary('Divide', main, mean, -1200), stray, mul(mix, mul(wild, number(.75)))), top)
                nap = blend(vec(1, 1, 1), blend(binary('Divide', tap(drape), calm, -1200), stray, mix), top)
                grit = grey(tap(fine))
                gritty = binary('Divide', grit, grey(calm), -1200)

                red, green, blue = pick(base, 'r'), pick(base, 'g'), pick(base, 'b')
                peak = binary('Max', binary('Max', red, green, -1900), binary('Max', blue, number(.02), -1900), -1700)

                def gap(a, b, gain, bias):
                    ratio = binary('Divide', binary('Subtract', a, b, -1600), peak, -1500)
                    return sat(add(mul(ratio, number(gain)), number(bias)))

                leaf = gap(green, red, 6, 0)
                warm = gap(green, blue, 12, -.3)
                cloth = mul(gap(red, green, 8, -4.8), invert(warm))
                hard = mul(mul(invert(leaf), invert(cloth)), blend(number(1), warm, param('Plank', 0)))
                # Venue skins cover every hue. Sand, stone and timber still spare grass and cloth.
                skin = param('Cover', 0)
                hard = blend(hard, number(1), skin)

                def apart(a, b, mark):
                    ratio = binary('Divide', binary('Subtract', a, b, -1600), peak, -1500)
                    return link(add(ratio, number(-mark)), node('Abs', -1400))

                # A second ground on some maps, told apart by the paint: planks on the ships, soil under the
                # lawn, worn flagstones on the plain floors of the abbey. Weave picks those hues, otherwise it lies on bare brown.
                brown = gap(red, green, 6, -2.1)
                woven = binary('Max', gap(green, red, 6, -2), cloth, -1200)
                other = blend(brown, woven, param('Weave', 0))
                other = sat(add(other, mul(add(other, number(-1)), param('Firm', 0))))
                soil = other
                # On the lawn maps blades grow on green paint only, bluish grey does not count. Roads, plaster, cars and trunks take the second ground.
                other = blend(other, invert(mul(leaf, gap(green, blue, 6, -.3))), param('Turf', 0))
                other = mul(other, param('Second', 0))
                span = param('UnderTile', 1 / 104)
                shelf_top = mul(plan, span, -2100)
                # Height runs across the picture, so planks lie level along a hull.
                shelf_north, shelf_east = mul(pick(world, 'rb'), span), mul(pick(world, 'gb'), span)

                def level_planks(coords):
                    return binary('AppendVector', pick(coords, 'g'), pick(coords, 'r'), -1950)

                shelf_north, shelf_east = level_planks(shelf_north), level_planks(shelf_east)
                even = binary('Max', tap(shelf_top, 'Under', 9), floor, -1500)
                body2 = blend(blend(tap(shelf_north, 'Under'), tap(shelf_east, 'Under'), turn), tap(shelf_top, 'Under'), top)
                body2 = binary('Divide', body2, even, -1200)
                under = blend(under, form(shelf_top, 'UnderForm'), other)

                def upright(shot):
                    return binary('AppendVector', level_planks(pick(shot, 'rg')), pick(shot, 'b'), -1700)

                ahead = blend(ahead, upright(form(shelf_north, 'UnderForm')), other)
                aside = blend(aside, upright(form(shelf_east, 'UnderForm')), other)

                card = sat(add(number(1.5), mul(add(apart(red, green, .587), apart(green, blue, .312)), number(-20))))
                plain = mul(invert(cloth), invert(card))
                luma = grey(base)
                cliff = sat(mul(add(number(.84), mul(up, number(-1))), number(3.2)))
                flat = sat(mul(add(up, number(-.74)), number(6)))
                sand = mul(mul(mul(warm, invert(leaf)), plain), mul(flat, sat(add(mul(luma, number(5)), number(-.6)))))
                rock = mul(mul(mul(cliff, wild), plain), add(number(1), mul(leaf, number(-.5))))
                # Soil shows its layers and stones, planks and flagstones have none.
                rock = blend(rock, mul(mul(cliff, soil), param('Beds', 0)), other)
                crisp = sat(add(binary('Divide', number(1500), node('PixelDepth', -2600), -1900), number(-.25)))

                sway = cloud(.011, -2.6, 2.6)
                phase = add(add(mul(pick(world, 'r'), number(.094)), mul(pick(world, 'g'), number(.058))), sway)
                phase = add(phase, mul(mul(mul(mix, mix), add(number(3), mul(mix, number(-2)))), number(.6)))
                crest = link(phase, node('Sine', -1300))
                lean = link(add(phase, number(.25)), node('Sine', -1300))
                ripple = mul(mul(sand, dune), mul(crisp, sat(add(add(mix, broad), number(-.4)))))
                ripple = mul(ripple, sat(mul(add(up, number(-.86)), number(9))))

                beds = sat(cloud(.027, -1, 2, 2, .16))
                thin = cloud(.068, 0, 1, 1, .17)
                ledge = mul(mul(mix, crisp), add(number(.3), mul(broad, number(.7))))
                seam = mul(sat(mul(add(thin, number(-.42)), number(-4))), ledge)
                bed = blend(vec(.80, .84, .93), vec(1.24, 1.07, .85), blend(beds, mix, mul(broad, number(.6))))
                bed = blend(bed, vec(1.34, 1.27, 1.16),
                            mul(sat(mul(add(thin, number(-.55)), number(4))), mul(ledge, number(.6))))
                bed = mul(bed, add(number(1), mul(seam, number(-.3))))

                detail = limit(blend(blend(nap, body, hard), body2, other), .3, 1.7)
                hard = binary('Max', hard, other, -1100)
                height = grey(detail)
                tone = mul(param('Contrast', .7), add(number(1), mul(grey(base), number(-.4))))
                # Venue skins lose contrast with distance, which hides repeats in wide shots.
                near = sat(add(binary('Divide', number(900), node('PixelDepth', -2600), -1900), number(.35)))
                tone = mul(tone, blend(number(1), near, skin))
                # Damp band up to about 12 units above the water. TendSea sets Tide, the default is dry.
                rise = mul(binary('Subtract', param('Tide', -100000), pick(world, 'b'), -1900), number(1 / 12))
                rise = mul(rise, blend(number(1), number(.55), wild))
                run = sat(add(mul(rise, number(.5)), add(number(1), mul(mul(sway, number(.06)), wild))))
                wet = sat(binary('Subtract', mul(run, number(2)), add(number(.65), mul(height, number(.35))), -1000))
                # Rain wets everything that faces the sky. Water stands where level ground lies in a hollow of the noise.
                rain = param('Rain', 0)
                sheet = mul(rain, mul(sat(add(mul(up, number(2.4)), number(-.7))), add(number(.7), mul(broad, number(.3)))))
                pool = sat(add(add(mul(broad, number(2.6)), mul(mix, number(1.6))), add(number(-1.85), mul(height, number(-.3)))))
                pool = mul(mul(pool, sat(mul(add(up, number(-.95)), number(30)))), mul(rain, add(number(1), mul(leaf, number(-.45)))))
                wet = binary('Max', wet, binary('Max', sheet, pool, -1000), -950)
                # Falling snow settles on whatever faces the sky: closed on level ground, patchy on slopes, none at the waterline.
                drift = add(add(mul(up, number(3.2)), mul(broad, number(1.1))), add(mul(mix, number(.7)), mul(height, number(-.35))))
                drift = sat(mul(add(drift, number(-2.5)), number(1.8)))
                drift = mul(mul(param('Snow', 0), drift), invert(wet))
                strand = link(add(run, number(-.6)), node('Abs', -1400))
                strand = mul(sat(add(number(1), mul(strand, number(-22)))), mul(mul(sand, wild), sat(add(gritty, number(-.2)))))
                coarse = param('Rough', 1)
                loose = param('Grit', 1)
                speck = add(number(1), mul(mul(add(gritty, number(-1)), top), mul(loose, number(.3))))
                patch = node('Noise', -2600, scale=.008, levels=2, turbulence=False, output_min=.88, output_max=1.04)
                flank = blend(vec(.92, .91, .96), vec(1, 1, 1), sat(up))
                gloom = invert(sat(mul(luma, number(5))))
                base = mul(base, add(number(1), mul(mul(mul(gloom, gloom), mul(cliff, relit)), number(1.6))), -1500)
                lush = mul(leaf, meadow)
                grass = blend(blend(vec(.74, .94, .66), vec(1.30, 1.12, .62), broad),
                              vec(.66, 1.06, .92), mul(mix, number(.5)))
                base = mul(base, blend(vec(1, 1, 1), grass, lush), -1460)
                base = mul(base, blend(number(1), cloud(.16, .7, 1.3), mul(lush, crisp)), -1440)
                earth = blend(vec(.89, .85, .84), vec(1.09, 1.06, 1), broad)
                aged = add(number(.35), mul(sat(add(wild, param('Plank', 0))), number(.65)))
                base = mul(base, blend(vec(1, 1, 1), earth, mul(invert(leaf), aged)), -1420)
                base = mul(base, blend(vec(1, 1, 1), bed, rock), -1400)
                base = mul(base, add(number(1), mul(mul(crest, ripple), number(.075))), -1350)
                base = mul(mul(base, blend(vec(1, 1, 1), detail, tone)), mul(mul(speck, patch), flank), -1300)
                # Rough, porous ground darkens more when wet than glazed tiles or metal.
                damp = blend(vec(.7, .7, .7), blend(vec(.54, .48, .42), vec(.46, .53, .42), cliff), wild)
                base = mul(base, blend(vec(1, 1, 1), damp, sat(mul(wet, coarse))), -1250)
                base = mul(base, blend(vec(1, 1, 1), vec(.62, .60, .60), binary('Max', sheet, pool, -1000)), -1245)
                base = mul(base, add(number(1), mul(strand, number(.32))), -1240)
                snow = node('VectorParameter', -2600, parameter_name='SnowHue', default_value=u.LinearColor(.78, .90, 1.06, 1))
                snow = mul(snow, add(number(.92), mul(gritty, number(.08))))
                base = limit(blend(base, snow, drift), 0.0, .94)
                # Blue that paint cannot give back under a low sun comes as a faint light, like the sky inside real snow.
                chill = mul(mul(limit(add(snow, number(-.94)), 0.0, 2.0), number(.22)), drift)

                # Snow glints reuse the grit sample, so mipmaps fade them out before they can shimmer.
                glint = mul(mul(sat(mul(add(gritty, number(-1.25)), number(5))), top), param('Glint', 0))
                worn = limit(add(coarse, mul(add(height, mul(gritty, number(.3))), number(-.12))), .2, 1.0)
                polish = blend(blend(pick(ahead, 'b'), pick(aside, 'b'), turn), pick(under, 'b'), top)
                worn = blend(worn, polish, mul(hard, number(.75)))
                worn = blend(worn, number(.3), sat(add(mul(glint, number(.6)), mul(wet, number(.65)))))
                worn = blend(blend(worn, number(.06), pool), number(.74), drift)
                # Cloth and leaves stay matt. Under a low sun the varnish of the planks bleached the teal tablecloths to sand.
                gleam = mul(hard, invert(mul(other, param('Weave', 0))))
                gleam = mul(param('Gloss', .3), blend(number(.2), number(1), gleam))
                shine = add(mul(sat(mul(height, number(.9))), gleam), mul(glint, number(.2)))
                output(param('Metal', 0), 'METALLIC')
                output(sat(add(mul(height, number(.55)), number(.5))), 'AMBIENT_OCCLUSION')

                slope = add(mul(tilt(under), mul(param('Relief', .7), hard)),
                            mul(bumps(fine, .002, grit, grey(calm)), mul(loose, number(.22))))
                dunes = mul(node('Constant2Vector', -2600, r=.85, g=.52), mul(mul(lean, ripple), number(.16)))
                level = binary('AppendVector', mul(limit(add(slope, dunes), -1.3, 1.3), mul(invert(mul(pool, number(.94))), invert(mul(drift, number(.6))))), number(0), -700)
                carve = mul(mul(param('Relief', .7), hard), add(number(.9), mul(rock, number(-.4))))
                lanes = limit(mul(tilt(ahead), carve), -1.1, 1.1)
                files = limit(mul(tilt(aside), carve), -1.1, 1.1)
                lanes = binary('AppendVector', binary('AppendVector', pick(lanes, 'r'), number(0), -800), pick(lanes, 'g'), -700)
                files = binary('AppendVector', number(0), files, -700)
                shelf = mul(add(thin, number(-.5)), mul(mul(rock, ledge), number(-.4)))
                shelf = binary('AppendVector', node('Constant2Vector', -2600, r=0.0, g=0.0), shelf, -700)
                push = blend(add(blend(lanes, files, turn), shelf), level, top)
                bent = link(binary('Subtract', face, push, -600), node('Normalize', -500))
                output(mul(bent, node('TwoSidedSign', -2600), -300), 'NORMAL')
            elif ground and lite:
                def axes(expr, keep):
                    return link(expr, node('ComponentMask', -2300, r='r' in keep, g='g' in keep, b='b' in keep, a=False))

                def grit(coords, **level):
                    shot = link(coords, node('TextureSample', -1800, texture=skins['Grain'],
                                             sampler_type=u.MaterialSamplerType.SAMPLERTYPE_COLOR,
                                             sampler_source=u.SamplerSourceMode.SSM_FROM_TEXTURE_ASSET, **level))
                    return binary('DotProduct', shot, vec(.3, .59, .11), -1400)

                world = node('WorldPosition', -2900)
                plan = axes(world, 'rg')
                steep = link(up, node('Abs', -2200))
                top = sat(mul(add(steep, number(-.45)), number(5)))
                pane = sat(mul(add(steep, number(-.55)), number(400)))
                wide = mul(plan, number(1 / 54), -2100)
                fine = mul(plan, number(1 / 13.1), -2100)
                strata = mul(add(axes(world, 'rb'), axes(world, 'gb'), -2200),
                             node('Constant2Vector', -2600, r=1 / 420, g=1 / 80), -2100)
                weave = add(mul(fine, pane, -2000), mul(strata, link(pane, node('OneMinus', -2100)), -2000), -1900)
                calm = binary('Max', grit(wide, mip_value_mode=u.TextureMipValueMode.TMVM_MIP_LEVEL, const_mip_value=11),
                              number(.02), -1200)
                broad = binary('Divide', grit(wide), calm, -1100)
                detail = binary('Divide', grit(weave), calm, -1100)
                crest = add(add(mul(broad, number(.42)), mul(detail, number(.3))), number(.34))
                wall = add(mul(detail, number(.5)), number(.22))
                relief = link(blend(wall, crest, top), node('Clamp', -700, min_default=.5, max_default=1.45))
                wet = sat(add(mul(binary('Subtract', param('Tide', -100000), axes(world, 'b'), -2000), number(1 / 6)), number(1)))
                base = mul(mul(base, relief), add(number(1), mul(wet, number(-.3))), -600)
            elif ground:
                grain = node('Noise', -2600, scale=.06, levels=2, turbulence=False, output_min=.86, output_max=1.08)
                patch = node('Noise', -2600, scale=.008, levels=2, turbulence=False, output_min=.8, output_max=1.02)
                speck = node('Noise', -2600, scale=.4, levels=1, turbulence=False, output_min=-.12, output_max=.05)
                near = link(binary('Divide', number(700), node('PixelDepth', -2600), -1900), node('Saturate', -1700))
                base = mul(mul(base, mul(grain, patch)), add(number(1), mul(speck, near)), -1500)
                flank = blend(vec(.78, .76, .8), vec(1, 1, 1), link(up, node('Saturate', -1900)))
                base = mul(base, flank, -1300)
            if matt:
                material.set_editor_property('tangent_space_normal', False)
                # Weathered scenery: stains, rain streaks, scuffs and dust. The pattern lives in model space,
                # so it has no seams and stays put on moving parts.
                def scatter(scale, levels):
                    return link(mul(place, scale if not isinstance(scale, (int, float)) else number(scale), -2000),
                                node('Noise', -1900, scale=1.0, levels=levels, turbulence=False,
                                     output_min=-1.0, output_max=1.0))

                def ramp(expr, low, high):
                    return sat(mul(add(expr, number(-low)), number(1 / (high - low))))

                height = node('ComponentMask', -2300, r=True, g=False, b=False, a=False)
                link(node('TextureCoordinate', -2600, coordinate_index=1), height)
                place = node('AppendVector', -2200)
                link(uv, place, 'A')
                link(height, place, 'B')
                place = mul(mul(place, number(100), -2150), param('Density', 1), -2100)
                close = sat(binary('Divide', number(520), node('PixelDepth', -2600), -1900))
                # Houses of the backdrop. The kind is a whole number, so exactly one picture counts, or none.
                def part(expr, axis):
                    return link(expr, node('ComponentMask', -2100, r='r' in axis, g='g' in axis, b='b' in axis, a=False))

                def flip(expr):
                    return link(expr, node('OneMinus', -1150))

                kind = part(node('TextureCoordinate', -2600, coordinate_index=1), 'g')

                def is_kind(rank):
                    return sat(add(number(1), mul(link(add(kind, number(-rank)), node('Abs', -2000)), number(-2))))
                spread, pane, shot, clad = node('TextureCoordinate', -2600, coordinate_index=2), is_kind(len(walls) + 1), None, None
                gloss, steel = is_kind(len(walls) + 2), is_kind(len(walls) + 3)
                sleek = sat(add(add(pane, gloss), steel))
                for rank, label in enumerate(walls, 1):
                    if label in skins:
                        share = is_kind(rank)
                        tap = mul(link(spread, node('TextureSample', -1950, texture=skins[label],
                                                    sampler_type=u.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR,
                                                    sampler_source=u.SamplerSourceMode.SSM_FROM_TEXTURE_ASSET)), share)
                        shot, clad = (tap, share) if shot is None else (add(shot, tap), add(clad, share))
                if clad is not None:
                    bright = add(mul(part(shot, 'b'), number(1 / WHITE)), flip(clad))
                    # The joints of brickwork stay pale lime, whatever the colour of the bricks.
                    lime = mul(mul(ramp(bright, 1.18, 1.42), is_kind(1)), number(.6))
                    washed = mul(add(binary('DotProduct', base, vec(.3, .59, .11), -1400), number(.03)), vec(1.25, 1.18, 1.05))
                    base = blend(mul(base, bright), washed, lime)
                base = mul(base, blend(number(1), number(.55), pane))
                stain, grain = scatter(.022, 3), mul(scatter(1.7, 2), close)
                fine = mul(scatter(6.5, 1), mul(close, close))
                scuff = mul(ramp(scatter(.38, 3), .50, .56), close)
                upright = link(sat(mul(link(up, node('Abs', -2200)), number(1.6))), node('OneMinus', -1150))
                streak = mul(ramp(scatter(vec(.60, .60, .03), 2), .10, .7), upright)
                dust = mul(ramp(up, .55, .95), ramp(stain, -.35, .45))
                grey = binary('DotProduct', base, vec(.3, .59, .11), -1400)
                aged = blend(base, grey, number(.10))
                mottle = add(number(1), add(mul(stain, number(.17)), add(mul(grain, number(.045)), mul(fine, number(.05)))))
                aged = mul(mul(aged, mottle), add(number(1), mul(streak, number(-.15))))
                aged = mul(aged, add(number(1), mul(scuff, number(.09))))
                aged = blend(aged, add(mul(aged, number(.8)), vec(.052, .047, .038)), mul(dust, number(.32)))
                # Lacquer and polished metal are kept clean, dust only dulls them a little.
                aged = blend(aged, base, mul(sat(add(gloss, steel)), number(.7)))
                base = blend(aged, base, sat(glow))

                # Bump from screen derivatives of a height in world units. The epsilon keeps grazing pixels finite.
                rise = add(add(mul(grain, number(.045)), mul(fine, number(.022))), mul(scuff, number(-.03)))
                rise = mul(rise, flip(sleek))
                facet = link(node('VertexNormalWS', -2600), node('Normalize', -2400))
                spot = node('WorldPosition', -2900)
                du, dv = link(spot, node('DDX', -2700)), link(spot, node('DDY', -2700))
                across, down = binary('CrossProduct', dv, facet, -2500), binary('CrossProduct', facet, du, -2500)
                area = binary('DotProduct', du, across, -2300)
                spare = binary('Divide', area, add(mul(area, area), number(1e-9)), -1400)
                slope = add(mul(across, link(rise, node('DDX', -700))), mul(down, link(rise, node('DDY', -700))))
                slope = link(mul(slope, spare), node('Clamp', -500, min_default=-.4, max_default=.4))
                if clad is not None:
                    # The wall pictures hold the slope along both axes. One picture is 256 world units wide.
                    steep = mul(add(part(shot, 'rg'), mul(clad, number(-.5))), number(2 * STEEP * 256 * .8))
                    along = binary('DotProduct', steep, link(spread, node('DDX', -700)), -650)
                    upward = binary('DotProduct', steep, link(spread, node('DDY', -700)), -650)
                    relief = mul(add(mul(across, along), mul(down, upward)), spare)
                    slope = add(slope, link(relief, node('Clamp', -500, min_default=-1.0, max_default=1.0)))
                bent = link(binary('Subtract', facet, slope, -450), node('Normalize', -400))
                output(mul(bent, node('TwoSidedSign', -2600), -300), 'NORMAL')
            shade = base
            light = mul(base, glow)
            if textured:
                ambient = blend(vec(.17, .14, .11), vec(.25, .29, .36), add(mul(up, number(.5)), number(.5)))
                light = add(light, mul(mul(mul(base, ambient), mul(cliff, relit)), lit))
            elif ground and lite:
                light = add(light, mul(mul(base, vec(.05, .055, .065)), lit))
            rough = worn if textured else number(.86 if ground else .5)
            if matt:
                rough = add(add(number(.60), mul(stain, number(.16))), add(mul(grain, number(.10)), mul(dust, number(.16))))
                rough = link(add(rough, mul(streak, number(-.08))), node('Clamp', -500, min_default=.3, max_default=1.0))
                rough = blend(rough, number(.07), pane)
                haze = add(mul(stain, number(.07)), mul(dust, number(.12)))
                rough = blend(rough, add(number(.17), haze), gloss)
                rough = blend(rough, add(number(.27), haze), steel)
                rough = add(rough, mul(is_kind(walls.index('Wall_metal') + 1), number(-.17)))
                rough = sat(add(rough, mul(is_kind(walls.index('Wall_cloth') + 1), number(.2))))
                output(mul(steel, number(.88)), 'METALLIC')
            if not ground:
                coat = mul(param('Coat', 0), lit)
                if fur:
                    crown = node('ComponentMask', -2300, r=True, g=False, b=False, a=False)
                    link(node('TextureCoordinate', -2600, coordinate_index=1), crown)
                    local = node('AppendVector', -2100)
                    link(uv, local, 'A')
                    link(crown, local, 'B')
                    strand = link(mul(local, vec(900, 900, 170), -2000), node(
                        'Noise', -1900, scale=1.0, levels=2, turbulence=False, output_min=-1.0, output_max=1.0))
                    tuft = link(mul(local, vec(140, 140, 60), -2000), node(
                        'Noise', -1900, scale=1.0, levels=1, turbulence=False, output_min=-1.0, output_max=1.0))
                    close = sat(binary('Divide', number(150), node('PixelDepth', -2600), -1900))
                    # Coat-space mapping anchored to bind coordinates, including when the jaw deforms.
                    # R: fine hairs, G: larger locks, B: iris filaments. Mean linear intensity is .5.
                    def pelt(axis, scale, channel):
                        row = node('AppendVector', -2100)
                        link(link(uv, node('ComponentMask', -2200, r=axis=='x', g=axis=='z', b=False, a=False)), row, 'A')
                        link(crown, row, 'B')
                        shot = link(mul(row, number(scale), -2000), node('TextureSample', -1800, texture=skins['Pelt'],
                            sampler_type=u.MaterialSamplerType.SAMPLERTYPE_COLOR,
                            sampler_source=u.SamplerSourceMode.SSM_FROM_TEXTURE_ASSET))
                        return add(link(shot, node('ComponentMask', -1450, r=channel=='r', g=channel=='g', b=False, a=False)), number(-.5))
                    silk = add(mul(pelt('z', 11, 'r'), number(.61)), mul(pelt('x', 7, 'g'), number(.48)))
                    pile = add(mul(add(mul(strand, number(.14)), silk), close), mul(tuft, number(.105)))
                    pile = mul(pile, mul(coat, param('Nap', 0)))
                    base = mul(base, add(number(1), pile), -1500)
                    # Soot dulls the whole coat and lies thick in ragged patches. Water darkens it lock by lock and
                    # makes it shine. groom() repeats this at the same places for the fibres.
                    soak, soot = param('Soak', 0), param('Soot', 0)
                    grime = link(mul(local, vec(15, 15, 21), -2000), node(
                        'Noise', -1900, scale=1.0, levels=4, turbulence=False, output_min=0.0, output_max=1.0))
                    ash = add(number(.34), mul(sat(add(mul(add(grime, number(-.3)), number(1.9)), mul(pile, number(.9)))), number(.46)))
                    ash = mul(ash, mul(soot, coat))
                    damp = mul(soak, sat(add(number(.4), mul(pile, number(.65)))))
                    stain = mul(link(mul(ash, number(.93)), node('OneMinus', -1150)), link(damp, node('OneMinus', -1150)))
                sky = add(mul(up, number(.5)), number(.5))
                luma = binary('DotProduct', base, vec(.3, .59, .11), -1400)
                dark = mul(coat, link(link(mul(luma, number(4)), node('Saturate', -1300)), node('OneMinus', -1150)))
                soft = link(link(mul(luma, number(1.4)), node('Saturate', -1300)), node('OneMinus', -1150))
                shade = add(mul(base, add(number(1), dark)), mul(dark, vec(.02, .018, .022)))
                if fur:
                    shade = mul(shade, stain)
                fill = mul(mul(shade, soft), add(number(.16), mul(sky, number(.29))))
                halo = node('Fresnel', -1700, exponent=2.9, base_reflect_fraction=0.0)
                rim = mul(mul(halo, blend(vec(.085, .11, .15), vec(.3, .25, .185), sky)),
                          add(number(.35), mul(soft, number(.65))))
                if fur:
                    rim = mul(rim, mul(number(.42), stain))  # Fibres draw the outline. A strong rim looks like plastic.
                light = add(add(light, mul(edge, vec(.05, .053, .058))), mul(coat, add(fill, rim)))
                rough = blend(number(.5), number(.82), coat)
                if fur:
                    rough = add(rough, mul(pile, number(-.5)))
                    rough = add(blend(rough, number(.3), mul(soak, number(.8))), mul(ash, number(.12)))

                    def flex():
                        # Regions 5 (head), 6 (mouth) and 7 (open mouth) of flex() in runtime/core/gl.js.
                        # Offsets are in game units. All of them are zero while FaceRegion is 0.
                        def channel(index, axis):
                            return link(node('TextureCoordinate', -2600, coordinate_index=index), node(
                                'ComponentMask', -2300, r=axis == 'r', g=axis == 'g', b=False, a=False))

                        def weigh(*terms):
                            total = None
                            for weight, expr in terms:
                                part = mul(expr, number(weight))
                                total = part if total is None else add(total, part)
                            return total

                        def flip(expr):
                            return link(expr, node('OneMinus', -1150))

                        def size(expr):
                            return link(expr, node('Abs', -1150))

                        region = param('FaceRegion', 0)
                        gape, purr, wide, press = [param('Lip' + k, 0) for k in ('Open', 'Round', 'Wide', 'Press')]
                        left, right = param('BrowL', 0), param('BrowR', 0)
                        grin, tilt = param('FaceCurl', 0), param('FaceTilt', 0)
                        z = mul(channel(0, 'g'), number(100))
                        y = mul(channel(1, 'r'), number(100))
                        chin, pad, arch = channel(2, 'r'), channel(2, 'g'), channel(3, 'r')
                        head = sat(flip(size(add(region, number(-5)))))
                        mouth = sat(add(region, number(-5)))
                        jaw = sat(add(region, number(-6)))

                        # Brows, chin and cheeks. The centre line (z = 0) counts as the negative side.
                        half = sat(mul(z, number(1e6)))
                        side = add(mul(half, number(2)), number(-1))
                        lift = mul(blend(right, left, half), arch)
                        curl = mul(grin, add(number(.7), mul(mul(side, tilt), number(.3))))
                        dx = weigh((.27, mul(pad, purr)), (-.16, mul(chin, gape)), (-.2, lift))
                        dy = add(mul(chin, weigh((-.65, gape), (.16, press))), mul(lift, number(.84)))
                        dy = add(dy, mul(pad, weigh((.49, curl), (-.1, press), (.09, wide))))
                        dz = add(mul(side, weigh((.22, curl), (.15, wide))), mul(mul(z, purr), number(-.09)))
                        dz = mul(pad, dz)

                        # Both lips share one curve, so the mouth meets the muzzle at each corner.
                        s = link(mul(z, number(.49)), node('Clamp', -1100, min_default=-1.0, max_default=1.0))
                        square = mul(s, s)
                        lip = sat(add(number(1.02), mul(y, number(-1))))
                        bow = mul(mul(size(s), flip(size(s))), number(4))
                        t = sat(mul(add(gape, number(-.04)), number(1 / .27)))  # smoothstep(.04, .31, LipOpen)
                        purse = mul(purr, mul(mul(t, t), add(number(3), mul(t, number(-2)))))
                        rise = mul(square, weigh((.33, grin), (.18, mul(tilt, s)), (.11, wide)))
                        rise = add(rise, mul(purse, weigh((.245, bow), (-.6, square))))
                        rise = mul(lip, add(rise, mul(mul(press, bow), number(.155))))
                        # The open mouth is squashed by its transform. Undo that here, never dividing by zero.
                        gap = binary('Max', number(.055), add(number(.055), mul(gape, number(.98))), -950)
                        rise = binary('Divide', rise, blend(number(1), gap, jaw), -680)

                        # Game (x, y, z) is Unreal local (2x, 2z, 2y). The transform keeps component scale.
                        flat = binary('AppendVector', mul(head, dx), mul(head, dz), -500)
                        shift = binary('AppendVector', flat, add(mul(head, dy), mul(mouth, rise)), -400)
                        return link(mul(shift, number(2)), node(
                            'Transform', -300,
                            transform_source_type=u.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_LOCAL,
                            transform_type=u.MaterialVectorCoordTransform.TRANSFORM_WORLD))

                    output(flex(), 'WORLD_POSITION_OFFSET')
            if ground and 'Inlay_tavern' in skins and (textured or lite):
                # Use a fixed world projection across mesh boundaries. The field spans the whole
                # play space (2048 gameplay units, more on the larger village maps, see InlaySpan).
                # Both qualities sample one map, mip filtered.
                plate = link(mul(plan, mul(param('InlaySpan', 1), number(1 / 4096), -2550), -2400), node(
                    'TextureSampleParameter2D', -1950, parameter_name='Inlay',
                    texture=skins['Inlay_tavern'], sampler_type=u.MaterialSamplerType.SAMPLERTYPE_COLOR,
                    sampler_source=u.SamplerSourceMode.SSM_FROM_TEXTURE_ASSET))
                mask = node('Multiply', -1150, const_b=1.0)
                link(plate, mask, 'A', 'A')
                pigment = sat(mul(add(mask, number(-8 / 255)), number(255 / 247)))
                # Vertex alpha is one on the unbroken surface and fades toward a fresh crater.
                support = node('Multiply', -980)
                link(vc, support, 'A', 'A')
                link(param('InlayStrength', 0), support, 'B')
                field = mul(sat(mul(add(up, number(-.52)), number(2.6))), support)
                ink = sat(mul(pigment, number(1.59)))
                print_light = sat(mul(add(pigment, number(-.65)), number(2.85)))
                body = mul(mul(base, plate), number(2.50))
                paint = mul(plate, add(vec(.53, .53, .53), mul(base, number(.65))))
                shade = sat(blend(base, blend(body, paint, ink), field))
                rough = blend(rough, number(.46), mul(ink, field))
                # Modest bounced light under ledges. Ultra uses the same albedo as Low.
                glow_map = mul(mul(plate, field), mul(print_light, number(.59)))
                if textured and 'Inlay_screens' in skins:
                    # Moving caustics and orchard shadows are world-projected from a packed,
                    # filtered light mask. Time is paused with the game. No per-frame CPU updates.
                    def screen(pos):
                        return link(pos, node('TextureSample', -1780, texture=skins['Inlay_screens'],
                                              sampler_type=u.MaterialSamplerType.SAMPLERTYPE_COLOR,
                                              sampler_source=u.SamplerSourceMode.SSM_FROM_TEXTURE_ASSET))

                    def v2(x, y):
                        return node('Constant2Vector', -2500, r=x, g=y)

                    t = node('Time', -2600, override_period=True, period=240.0)
                    uv1 = mul(add(plan, mul(pick(world, 'b'), v2(.47, .29))), number(1 / 720))
                    uv2 = mul(add(plan, mul(pick(world, 'b'), v2(.21, -.33))), number(1 / 486))
                    # An even number of mirrored periods, for a seamless clock reset.
                    a = screen(add(uv1, mul(t, v2(4 / 240, 2 / 240))))
                    b = screen(add(uv2, mul(t, v2(-6 / 240, 4 / 240))))
                    horizon = sat(mul(node('PixelDepth', -2000), number(1 / 2000)))
                    weight = mul(invert(mul(horizon, horizon)), support)
                    lace = add(mul(pick(a, 'r'), number(.64)), mul(pick(b, 'r'), number(.36)))
                    # Less sun travels up onto the undersides of arches than the seabed.
                    incidence = sat(mul(up, number(1.7)))
                    pool = mul(mul(lace, param('Pool', 0)), mul(weight, incidence))
                    shade = mul(shade, add(number(1), mul(pool, number(.93))))
                    light = add(light, mul(mul(pool, vec(.11, .33, .45)), lit))
                    rustle = mul(mul(pick(a, 'g'), param('Bough', 0)), mul(weight, top))
                    shade = mul(shade, blend(vec(1, 1, 1), vec(.11, .26, .47), rustle))

                bounce = mul(mul(shade, vec(.085, .108, .153)), param('Rebound', .46))
                light = add(light, mul(add(glow_map, bounce), lit))

                # A continuous cutaway across all terrain chunks. Reuse filtered noise from the
                # ground shader. The unpainted mask comes from deformation, not the plate texture.
                intact = node('Multiply', -1260, const_b=1.0)
                link(vc, intact, 'A', 'A')
                cut = link(intact, node('OneMinus', -1060))
                layer = node('VectorParameter', -1800, parameter_name='Stratum',
                             default_value=u.LinearColor(.36, .188, .105, 1))
                altitude = pick(world, 'b') if textured else axes(world, 'b')
                grain = sat(mul(gritty if textured else detail, number(.59)))
                # The counter is cut from joined walnut blocks. Coordinates use the same
                # 2:1 world scale as inlay and crater strata, including across chunk seams.
                axis = pick if textured else axes
                along = add(axis(world, 'r'), axis(world, 'g'))
                worktop = param('Worktop', 0)
                side = sat(mul(add(number(.83), mul(up, number(-1))), number(2.5)))
                maple = sat(mul(add(axis(vc, 'r'), mul(axis(vc, 'g'), number(-1.06))), number(5.2)))
                timber = mul(worktop, mul(side, maple))
                # The rounded lip rolls from honey into a narrow ivory enamel highlight.
                crown = sat(mul(add(up, number(-.055)), number(4)))
                lip = mul(crown, side)
                close = sat(binary('Divide', number(820), node('PixelDepth', -2400), -1780))
                bands = mul(altitude, number(1 / 64))
                join = link(bands, node('Cosine', -1150))
                gap = sat(mul(add(join, number(-.925)), number(14)))
                weld = sat(mul(add(join, number(-.66)), number(3.0)))
                patina = link(mul(bands, number(.41)), node('Sine', -1450))
                layer_tint = blend(vec(.42, .161, .046), vec(.665, .32, .109),
                                   sat(add(number(.42), mul(patina, number(.34)))))
                if textured:
                    # Long fibres bend continuously. Mip-filtered noise offsets phase,
                    # with fine growth rings attenuated before they reach pixel scale.
                    bend = link(mul(along, number(1 / 260)), node('Sine', -1690))
                    phase = add(mul(altitude, number(1 / 16)), add(mul(bend, number(.38)), mul(grain, number(.29))))
                    stripe = link(phase, node('Sine', -1420))
                    hair = link(add(mul(phase, number(2.66)), mul(grain, number(.32))), node('Sine', -1210))
                    fibre = add(mul(stripe, number(.115)), mul(mul(hair, close), number(.066)))
                    pigment = add(mul(fibre, close), add(number(.85), mul(grain, number(.29))))
                    layer_tint = mul(layer_tint, pigment)
                else:
                    layer_tint = mul(layer_tint, add(number(.8), mul(grain, number(.33))))
                solid_edge = mul(layer_tint, add(number(1), mul(close, add(mul(weld, number(.16)), mul(gap, number(-.50))))))
                veneer = blend(blend(shade, solid_edge, number(.84)), vec(.98, .701, .334), mul(crown, number(.74)))
                shade = blend(shade, veneer, timber)
                rough = blend(rough, blend(number(.59), number(.27), crown), timber)
                light = add(light, mul(mul(timber, lit), add(mul(veneer, number(.082)), mul(lip, vec(.041, .024, .012)))))
                # The market shelf has a folded metal rail and recessed joints.
                # All venue selectors are reset with the MID. The fresh cut below replaces these finishes.
                shelf = mul(side, param('Shelf', 0))
                bevel = sat(mul(add(up, number(.02)), number(4.85)))
                trim = mul(bevel, sat(mul(add(number(.55), mul(up, number(-1))), number(5))))
                seam = link(mul(along, number(1 / 126)), node('Cosine', -1280))
                groove = mul(close, sat(mul(add(seam, number(-.981)), number(55))))
                imprint = mul(shade, add(number(1), mul(groove, number(-.43))))
                rail = blend(vec(.249, .069, .026), vec(.96, .65, .21), sat(mul(bevel, number(1.16))))
                enamel = blend(imprint, rail, mul(trim, number(.91)))
                shade = blend(shade, enamel, shelf)
                rough = blend(rough, number(.32), mul(trim, shelf))
                light = add(light, mul(lit, mul(mul(trim, shelf), vec(.12, .049, .008))))
                # Reef ledges have cool reflected light under the arches. Algae grow
                # in irregular bands on the vertical rock. No extra texture lookups.
                reef = mul(side, param('ReefWall', 0))
                shade_under = sat(mul(up, number(-2.2)))
                fold = link(mul(along, number(1 / 352)), node('Sine', -1390))
                curve = add(mul(fold, number(.32)), mul(grain, number(.41)))
                reef_wave = link(add(mul(altitude, number(1 / 74)), curve), node('Sine', -1370))
                ridge = sat(mul(add(reef_wave, number(-.46)), number(2.2)))
                kelp = blend(shade, mul(shade, vec(.41, .96, .95)), mul(ridge, number(.53)))
                rim_light = mul(reef, add(mul(shade_under, number(.66)), mul(ridge, number(.24))))
                shade = blend(shade, kelp, reef)
                light = add(light, mul(lit, mul(rim_light, vec(.017, .137, .135))))
                depth = mul(altitude, param('BedFrequency', 1 / 62))
                wave = link(add(depth, mul(grain, number(.35))), node('Sine', -960))
                seam = sat(mul(add(wave, number(-.61)), number(2.6)))
                relief = add(add(number(.72), mul(grain, number(.42))), mul(wave, number(.14)))
                core = mul(blend(shade, layer, number(.64)), relief)
                core = blend(core, mul(layer, number(1.36)), mul(seam, number(.65)))
                edge = mul(mul(intact, cut), number(4))
                shade = blend(shade, core, cut)
                shade = sat(mul(shade, add(number(1), mul(edge, number(.22)))))
                rough = blend(rough, number(.86), cut)
                fill = add(mul(cut, number(.24)), mul(edge, number(.11)))
                light = add(light, mul(mul(core, fill), lit))
            output(mul(shade, lit), 'BASE_COLOR')
            output(rough, 'ROUGHNESS')
            output(shine if textured else blend(number(.38), number(.6), sleek) if matt else number(.2 if ground else .38), 'SPECULAR')
            if not solid:
                output(param('Opacity', 1), 'OPACITY_MASK')
            output(add(light, chill) if textured else light, 'EMISSIVE_COLOR')
    lib.layout_material_expressions(material)
    lib.recompile_material(material)
    if not assets.save_loaded_asset(material, only_if_is_dirty=False):
        raise RuntimeError('Material save failed ' + name)
    u.log('Clawtillery generated ' + key)


def groom(name, eye=False):
    # M_Strand shades the ribbons from ClawGroom.cpp. M_Iris covers the eye and pupil meshes.
    key = folder + '/' + name
    material = assets.load_asset(key) if assets.does_asset_exist(key) else (
        u.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, u.Material, u.MaterialFactoryNew()))
    if not material:
        raise RuntimeError(key)
    lib.delete_all_material_expressions(material)
    for k, v in (('two_sided', True), ('blend_mode', u.BlendMode.BLEND_OPAQUE),
                 ('shading_model', u.MaterialShadingModel.MSM_DEFAULT_LIT), ('tangent_space_normal', eye)):
        material.set_editor_property(k, v)

    def node(typ, *inputs, **attrs):
        # Plain numbers and colour tuples become constants.
        expr = lib.create_material_expression(material, getattr(u, 'MaterialExpression' + typ), 0, 0)
        if not expr:
            raise RuntimeError('Cannot create ' + typ)
        for k, v in attrs.items():
            expr.set_editor_property(k, v)
        for slot, source in zip(('',) if len(inputs) == 1 else ('A', 'B', 'Alpha'), inputs):
            if isinstance(source, tuple):
                source = node('Constant3Vector', constant=u.LinearColor(source[0], source[1], source[2], 1))
            elif isinstance(source, (int, float)):
                source = node('Constant', r=float(source))
            if not lib.connect_material_expressions(source, '', expr, slot):
                raise RuntimeError('Connection failed ' + name + ' ' + typ + ' ' + slot)
        return expr

    def output(expr, prop):
        if not lib.connect_material_property(expr, '', getattr(u.MaterialProperty, 'MP_' + prop)):
            raise RuntimeError('Cannot connect ' + prop)

    def mul(a, b):
        return node('Multiply', a, b)

    def add(a, b):
        return node('Add', a, b)

    def mix(a, b, t):
        return node('LinearInterpolate', a, b, t)

    def sat(a):
        return node('Saturate', a)

    def flip(a):
        return node('OneMinus', a)

    def size(a):
        return node('SquareRoot', node('DotProduct', a, a))

    def pick(a, axis):
        return node('ComponentMask', a, r=axis == 'r', g=axis == 'g', b=axis == 'b', a=False)

    pigment = node('VertexColor')
    base = mul(pigment, pigment)
    if eye:
        base = mul(base, node('VectorParameter', parameter_name='Tint', default_value=u.LinearColor(1, 1, 1, 1)))
        # LoadGeometry stores the local x and z in UV0 and the height in UV1, all divided by 100.
        flat = node('TextureCoordinate')
        x = mul(pick(flat, 'r'), 100)
        y = mul(pick(node('TextureCoordinate', coordinate_index=1), 'r'), 100)
        bow = mul(x, 1 / 2.34)
        # Undo the corner falloff of alleyEye. The rest depends on the ring, not on the lid shape.
        ring = add(mul(pick(flat, 'g'), 100), mul(mul(bow, bow), .16))
        iris = sat(mul(add(ring, -.34), 10))
        radius = node('SquareRoot', sat(mul(add(mul(ring, -1), .63), 3.1)))
        plane = node('AppendVector', x, y)
        spoke = node('Divide', plane, node('Max', size(plane), .05))
        fibre = node('Noise', node('AppendVector', mul(spoke, 9), mul(radius, 1.6)), scale=1.0, levels=3,
                     turbulence=False, output_min=0.0, output_max=1.0)
        # Sample the filament field along a radial spoke without an atan seam.
        rays = node('AppendVector', add(mul(pick(spoke, 'r'), .48), .5), add(mul(pick(spoke, 'g'), .42), mul(radius, .57)))
        textile = node('TextureSample', texture=skins['Pelt'], sampler_type=u.MaterialSamplerType.SAMPLERTYPE_COLOR,
                       sampler_source=u.SamplerSourceMode.SSM_FROM_TEXTURE_ASSET)
        if not lib.connect_material_expressions(rays, '', textile, ''):
            raise RuntimeError('Iris textile coordinates')
        rich = mul(base, mix(.42, 1.92, mix(fibre, pick(textile, 'b'), .51)))
        # A warm collar around the pupil and a dark limbal ring.
        rich = mix(rich, mul(rich, (1.7, 1.3, .6)), sat(add(mul(radius, -2.3), 1.35)))
        rich = mul(rich, mix(1, .35, sat(mul(add(radius, -.62), 3))))
        # Light entering from above gathers in the lower half of the iris.
        pool = sat(add(mul(y, -.4), .15))
        pupil = sat(mul(add(mul(size(node('AppendVector', mul(x, 1.15), mul(y, .93))), -1), 1.05), 8))
        glass = node('Max', iris, pupil)
        away = size(node('AppendVector', mul(add(x, .85), 2.3), mul(add(y, -.8), 1.9)))
        window = mul(sat(mul(add(mul(away, -1), 1), 4)), iris)
        # The modelled catchlights are the only nearly white vertices.
        pale = node('Min', node('Min', pick(pigment, 'r'), pick(pigment, 'g')), pick(pigment, 'b'))
        glint = node('Max', sat(mul(add(pale, -.68), 12)), mul(window, .46))
        output(mix(base, rich, iris), 'BASE_COLOR')
        output(add(mul(mul(rich, iris), mix(.13, .92, pool)), mul(glint, (1.5, 1.48, 1.4))), 'EMISSIVE_COLOR')
        output(mix(.5, .05, glass), 'ROUGHNESS')
        output(mix(.3, .65, glass), 'SPECULAR')
    else:
        # Same tone curve as M_Coat, so fibres and skin blend at every exposure.
        along = pick(node('TextureCoordinate'), 'r')
        # Soot and water like in M_Coat, at the same places of the body.
        soak, soot = [node('ScalarParameter', parameter_name=k, default_value=0.0) for k in ('Soak', 'Soot')]
        place = node('TransformPosition', node('WorldPosition'),
                     transform_source_type=u.MaterialPositionTransformSource.TRANSFORMPOSSOURCE_WORLD,
                     transform_type=u.MaterialPositionTransformSource.TRANSFORMPOSSOURCE_LOCAL)
        local = mul(place, 1 / 200)
        grime = node('Noise', mul(local, (15, 15, 21)), scale=1.0, levels=4, turbulence=False,
                     output_min=0.0, output_max=1.0)
        lock = node('Noise', mul(local, (110, 110, 50)), scale=1.0, levels=1, turbulence=False,
                    output_min=-1.0, output_max=1.0)
        ash = mul(add(mul(sat(add(mul(add(grime, -.3), 1.9), mul(lock, .15))), .46), .34), soot)
        damp = mul(soak, add(mul(lock, .14), .4))
        stain = mul(flip(mul(ash, .93)), flip(damp))
        face = node('Normalize', node('VertexNormalWS'))
        sky = add(mul(pick(face, 'b'), .5), .5)
        luma = node('DotProduct', base, (.3, .59, .11))
        dark = flip(sat(mul(luma, 4)))
        soft = flip(sat(mul(luma, 1.4)))
        shade = mul(add(mul(base, add(dark, 1)), mul(dark, (.02, .018, .022))), stain)
        fill = mul(mul(shade, soft), add(mul(sky, .29), .16))
        halo = node('Fresnel', exponent=2.9, base_reflect_fraction=0.0)
        rim = mul(mul(halo, mix((.085, .11, .15), (.3, .25, .185), sky)), mul(add(mul(soft, .65), .35), mul(stain, .42)))
        # Anisotropic sheen, strongest where a fibre lies across the line of sight.
        lie = node('DotProduct', node('Normalize', node('VertexTangentWS')), node('CameraVectorWS'))
        band = flip(mul(lie, lie))
        band = mul(band, band)
        band = mul(band, band)
        sheen = mul(mul(band, mul(along, sky)), add(mul(shade, .22), (.012, .012, .014)))
        output(shade, 'BASE_COLOR')
        output(add(add(fill, rim), mul(sheen, mul(add(mul(soak, 3.2), 1), flip(mul(ash, .8))))), 'EMISSIVE_COLOR')
        output(mix(mix(.78, .5, along), .27, mul(soak, .8)), 'ROUGHNESS')
        output(node('Constant', r=.3), 'SPECULAR')
        # Cancel the back face flip. Both sides of a ribbon are lit like the skin below.
        output(mul(face, node('TwoSidedSign')), 'NORMAL')
    lib.layout_material_expressions(material)
    lib.recompile_material(material)
    if not assets.save_loaded_asset(material, only_if_is_dirty=False):
        raise RuntimeError('Material save failed ' + name)
    u.log('Clawtillery generated ' + key)


if ticket:
    if len(skins) != len(labels) or len(digests) != len(labels):
        raise RuntimeError('Surface import incomplete')
    saved = os.path.join(u.Paths.convert_relative_path_to_full(u.Paths.project_dir()), 'Saved')
    os.makedirs(saved, exist_ok=True)
    with open(os.path.join(saved, 'ClawSurfaces.txt'), 'w', encoding='ascii') as stream:
        stream.write('ticket=' + ticket + '\n' + ''.join(k + '=' + v + '\n' for k, v in digests.items()))
    u.log('Clawtillery surfaces ready')
else:
    # Without the panoramas the game keeps the plain SkyAtmosphere sky.
    if all(k in skins for k in ('Sunset', 'Day', 'Night', 'Lagoon')):
        sky('M_Sky')
        sky('M_SkyLite', lite=True)
    generate('M_Paint')
    generate('M_Solid', solid=True)
    generate('M_Weathered', solid=True, matt=True)
    generate('M_Coat', solid=True, fur=True)
    groom('M_Strand')
    groom('M_Iris', eye=True)
    generate('M_Ground', solid=True, ground=True)
    if 'Grain' in skins:
        generate('M_GroundLite', solid=True, ground=True, lite=True)
    atelier()
    generate('M_Tide', water=True)
    generate('M_TideLite', water=True, lite=True)
    generate('M_Spark', spark=True)
    pyro('M_Pyro')
